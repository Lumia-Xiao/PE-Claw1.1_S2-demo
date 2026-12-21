import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const RELEASES = Object.freeze({
  's2-all-topologies-v4': Object.freeze({
    manifestSha256: 'a265b45203ec807527d7eff058436148f9a8e0288bae864b958294a718f5688c',
    publicationSha256: 'c60e1529937a894477e67fd841712b24c9db7fcd92b2f9c23ac1700556900dea',
    archiveSha256: '04561d3865681a2eeffb07a3e23183c69458a61ad91c5e1e9fb3344bce944542',
    fileCount: 976,
    topologyCount: 22,
    caseCount: 27,
  }),
  's2-all-topologies-v3': Object.freeze({
    manifestSha256: 'cfe13018752ebb6ed718a0ce9029aa2ae4e985633462d47478e746687e0a6f4c',
    publicationSha256: '14c0e14ed271528c48e9081b6e3e0a486a48dad2624505816bb66edd1f36f657',
    archiveSha256: '0078424e66e62cfe9828c3fa0f8eadffb68a5ee8dc99c621aa239713fbe2e4f6',
    fileCount: 976,
    topologyCount: 22,
    caseCount: 27,
  }),
})

const SHA256 = /^[0-9a-f]{64}$/
const FORBIDDEN_PARTS = new Set(['.git', '.github', 'outputs', '__pycache__', 'node_modules'])
const FORBIDDEN_NAMES = new Set(['.env', '.env.local', 'credentials.json', 'secrets.json'])
const FORBIDDEN_SUFFIXES = ['.py', '.pyc', '.pem', '.key', '.p12', '.pfx']

function fail(message) {
  throw new Error(message)
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function safeArchivePath(name) {
  if (typeof name !== 'string' || name.length === 0 || name.startsWith('/') || name.includes('\\') || name.includes(':')) {
    fail(`unsafe archive path ${JSON.stringify(name)}`)
  }
  const parts = name.split('/')
  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    fail(`unsafe archive path ${JSON.stringify(name)}`)
  }
  const devices = new Set(['CON', 'PRN', 'AUX', 'NUL'])
  for (let index = 1; index <= 9; index += 1) {
    devices.add(`COM${index}`)
    devices.add(`LPT${index}`)
  }
  for (const part of parts) {
    const base = part.split('.', 1)[0].toUpperCase()
    if (/[<>"|?*\x00-\x1f]/.test(part) || part.endsWith('.') || part.endsWith(' ') || devices.has(base)) {
      fail(`non-portable archive path ${JSON.stringify(name)}`)
    }
    if (FORBIDDEN_PARTS.has(part.toLowerCase())) fail(`forbidden internal path ${name}`)
  }
  const leaf = parts.at(-1).toLowerCase()
  if (FORBIDDEN_NAMES.has(leaf) || FORBIDDEN_SUFFIXES.some(suffix => leaf.endsWith(suffix))) {
    fail(`forbidden file type or credential path ${name}`)
  }
  return name
}

function crc32(bytes) {
  let value = 0xffffffff
  for (const byte of bytes) {
    value ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
    }
  }
  return (value ^ 0xffffffff) >>> 0
}

function parseZip(bytes, expectedFiles) {
  const minimum = Math.max(0, bytes.length - 0xffff - 22)
  let endOffset = -1
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset
      break
    }
  }
  if (endOffset < 0) fail('ZIP end record is missing')
  const disk = bytes.readUInt16LE(endOffset + 4)
  const centralDisk = bytes.readUInt16LE(endOffset + 6)
  const diskEntries = bytes.readUInt16LE(endOffset + 8)
  const entryCount = bytes.readUInt16LE(endOffset + 10)
  const centralSize = bytes.readUInt32LE(endOffset + 12)
  const centralOffset = bytes.readUInt32LE(endOffset + 16)
  const commentLength = bytes.readUInt16LE(endOffset + 20)
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== entryCount) fail('multi-disk ZIP is unsupported')
  if (endOffset + 22 + commentLength !== bytes.length) fail('ZIP has trailing or malformed bytes')
  if (centralOffset + centralSize !== endOffset) fail('ZIP central directory bounds are invalid')
  if (entryCount !== expectedFiles.size) fail('ZIP entry count does not match the publication record')

  const files = new Map()
  const seenFolded = new Set()
  let cursor = centralOffset
  for (let index = 0; index < entryCount; index += 1) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) fail('ZIP central directory entry is malformed')
    const madeBy = bytes.readUInt16LE(cursor + 4)
    const flags = bytes.readUInt16LE(cursor + 8)
    const method = bytes.readUInt16LE(cursor + 10)
    const checksum = bytes.readUInt32LE(cursor + 16)
    const compressedSize = bytes.readUInt32LE(cursor + 20)
    const uncompressedSize = bytes.readUInt32LE(cursor + 24)
    const nameLength = bytes.readUInt16LE(cursor + 28)
    const extraLength = bytes.readUInt16LE(cursor + 30)
    const commentSize = bytes.readUInt16LE(cursor + 32)
    const diskStart = bytes.readUInt16LE(cursor + 34)
    const externalAttributes = bytes.readUInt32LE(cursor + 38)
    const localOffset = bytes.readUInt32LE(cursor + 42)
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength)
    const name = safeArchivePath(new TextDecoder('utf-8', { fatal: true }).decode(nameBytes))
    cursor += 46 + nameLength + extraLength + commentSize
    if (diskStart !== 0 || (flags & 1) !== 0 || (flags & 8) !== 0) fail(`unsupported ZIP flags for ${name}`)
    if (method !== 0 && method !== 8) fail(`unsupported ZIP compression method for ${name}`)
    if (seenFolded.has(name.toLowerCase())) fail(`duplicate ZIP member ${name}`)
    seenFolded.add(name.toLowerCase())
    const hostSystem = madeBy >>> 8
    const mode = externalAttributes >>> 16
    if (name.endsWith('/') || (hostSystem === 3 && (mode & 0o170000) !== 0o100000)) {
      fail(`ZIP contains a directory, link, or special file ${name}`)
    }
    const expected = expectedFiles.get(name)
    if (!expected) fail(`unexpected ZIP file ${name}`)
    if (uncompressedSize !== expected.bytes) fail(`declared ZIP size mismatch for ${name}`)
    if (localOffset + 30 > centralOffset || bytes.readUInt32LE(localOffset) !== 0x04034b50) {
      fail(`ZIP local header is malformed for ${name}`)
    }
    const localFlags = bytes.readUInt16LE(localOffset + 6)
    const localMethod = bytes.readUInt16LE(localOffset + 8)
    const localNameLength = bytes.readUInt16LE(localOffset + 26)
    const localExtraLength = bytes.readUInt16LE(localOffset + 28)
    const localNameBytes = bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength)
    const localName = new TextDecoder('utf-8', { fatal: true }).decode(localNameBytes)
    if (localName !== name || localFlags !== flags || localMethod !== method) {
      fail(`ZIP local and central headers disagree for ${name}`)
    }
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const dataEnd = dataStart + compressedSize
    if (dataEnd > centralOffset) fail(`ZIP file data is outside bounds for ${name}`)
    const compressed = bytes.subarray(dataStart, dataEnd)
    let content
    try {
      content = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: expected.bytes + 1 })
    } catch (error) {
      fail(`cannot decompress ${name}: ${error.message}`)
    }
    if (content.length !== expected.bytes || sha256(content) !== expected.sha256) {
      fail(`ZIP content does not match the publication record for ${name}`)
    }
    if (crc32(content) !== checksum) fail(`ZIP CRC mismatch for ${name}`)
    files.set(name, content)
  }
  if (cursor !== centralOffset + centralSize) fail('ZIP central directory size is inconsistent')
  if (files.size !== expectedFiles.size) fail('ZIP file set does not match the publication record')
  return files
}

function parseArguments(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index]
    if (!['--release-id', '--input', '--output', '--github-output'].includes(key)) fail(`unknown argument ${key}`)
    if (options[key]) fail(`duplicate argument ${key}`)
    const value = argv[++index]
    if (!value || value.startsWith('--')) fail(`missing value for ${key}`)
    options[key] = value
  }
  for (const key of ['--release-id', '--input', '--output']) if (!options[key]) fail(`required argument ${key} is missing`)
  return options
}

export async function validateRelease({ releaseId, inputDirectory, outputDirectory, releaseSpecs = RELEASES }) {
  const spec = Object.hasOwn(releaseSpecs, releaseId) ? releaseSpecs[releaseId] : undefined
  if (!spec) fail(`release ID is not registered: ${releaseId}`)
  const input = path.resolve(inputDirectory)
  const output = path.resolve(outputDirectory)
  const names = (await readdir(input)).sort()
  const base = releaseId
  const expectedNames = [
    `${base}-publication.json`, `${base}.json`, `${base}.zip`, `${base}.zip.sha256`,
  ].sort()
  if (JSON.stringify(names) !== JSON.stringify(expectedNames)) fail('release staging directory has missing or extra assets')

  const manifestBytes = await readFile(path.join(input, `${base}.json`))
  const publicationBytes = await readFile(path.join(input, `${base}-publication.json`))
  const archiveBytes = await readFile(path.join(input, `${base}.zip`))
  const checksumBytes = await readFile(path.join(input, `${base}.zip.sha256`), 'utf8')
  if (sha256(manifestBytes) !== spec.manifestSha256) fail('release manifest SHA-256 does not match the registered release')
  if (sha256(publicationBytes) !== spec.publicationSha256) fail('publication record SHA-256 does not match the registered release')
  if (sha256(archiveBytes) !== spec.archiveSha256) fail('site ZIP SHA-256 does not match the registered release')
  if (checksumBytes !== `${spec.archiveSha256}  ${base}.zip\n`) fail('site ZIP checksum sidecar is invalid')

  let manifest
  let publication
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'))
    publication = JSON.parse(publicationBytes.toString('utf8'))
  } catch (error) {
    fail(`release metadata is invalid JSON: ${error.message}`)
  }
  if (manifest.release_id !== releaseId || publication.release_id !== releaseId) fail('release IDs disagree')
  if (publication.manifest?.sha256 !== spec.manifestSha256) fail('publication record manifest hash mismatch')
  if (publication.archive?.sha256 !== spec.archiveSha256) fail('publication record site archive hash mismatch')
  if (publication.file_count !== spec.fileCount || publication.file_count !== publication.files?.length) fail('publication file count mismatch')
  if (archiveBytes.length !== publication.archive.compressed_size_bytes) fail('compressed site size does not match publication record')
  if (publication.topology_count !== spec.topologyCount || manifest.topologies?.length !== spec.topologyCount) {
    fail('release topology count does not match the registered release')
  }
  if (publication.case_count !== spec.caseCount) fail('release case count does not match the registered release')
  if (!Array.isArray(publication.files) || !Array.isArray(publication.topologies)) fail('publication inventories are missing')

  const expectedFiles = new Map()
  for (const row of publication.files) {
    const safePath = safeArchivePath(row.path)
    if (expectedFiles.has(safePath)) fail(`duplicate publication path ${safePath}`)
    if (!Number.isSafeInteger(row.bytes) || row.bytes < 0 || !SHA256.test(row.sha256)) fail(`invalid publication file row ${safePath}`)
    expectedFiles.set(safePath, { bytes: row.bytes, sha256: row.sha256 })
  }
  const manifestTopologies = new Map(manifest.topologies.map(row => [row.topology_id, row]))
  if (manifestTopologies.size !== spec.topologyCount) fail('manifest has duplicate topology IDs')
  for (const row of publication.topologies) {
    const manifestRow = manifestTopologies.get(row.topology_id)
    if (!manifestRow || manifestRow.artifact_path !== row.artifact_path || manifestRow.package_sha256 !== row.package_sha256) {
      fail(`publication topology does not match manifest: ${row.topology_id}`)
    }
  }
  if (publication.topologies.length !== manifestTopologies.size) fail('publication topology inventory is incomplete')

  if (!expectedFiles.has('index.html') || publication.site_receipt?.path !== 'site-release.json') fail('required site root files are missing')
  const zipFiles = parseZip(archiveBytes, expectedFiles)
  const expandedSize = [...expectedFiles.values()].reduce((sum, row) => sum + row.bytes, 0)
  if (expandedSize !== publication.archive.expanded_size_bytes) fail('expanded site size does not match publication record')
  const siteReceiptBytes = zipFiles.get(publication.site_receipt?.path)
  if (!siteReceiptBytes || sha256(siteReceiptBytes) !== publication.site_receipt.sha256) fail('site receipt hash mismatch')
  const receipt = JSON.parse(siteReceiptBytes.toString('utf8'))
  if (receipt.release_id !== releaseId || receipt.manifest_sha256 !== spec.manifestSha256) fail('site receipt release identity mismatch')
  if (receipt.topology_count !== spec.topologyCount || receipt.case_count !== spec.caseCount) fail('site receipt counts mismatch')
  const receiptPackages = new Map((receipt.packages || []).map(row => [row.topology_id, row]))
  if (receiptPackages.size !== spec.topologyCount) fail('site receipt topology inventory is incomplete')
  for (const row of manifest.topologies) {
    const packageRow = receiptPackages.get(row.topology_id)
    if (!packageRow || packageRow.package_sha256 !== row.package_sha256
        || packageRow.route !== row.route || packageRow.category !== row.category) {
      fail(`site receipt package metadata mismatch: ${row.topology_id}`)
    }
    if (typeof row.route !== 'string' || !row.route.endsWith('/')) fail(`invalid package route: ${row.topology_id}`)
    const packageBytes = zipFiles.get(safeArchivePath(`${row.route}package.json`))
    if (!packageBytes || sha256(packageBytes) !== row.package_sha256) fail(`site package hash mismatch: ${row.topology_id}`)
  }

  if (await directoryExists(output)) {
    const existing = await readdir(output)
    if (existing.length !== 0) fail('output directory must be empty')
  } else {
    await mkdir(output, { recursive: true })
  }
  for (const [name, content] of zipFiles) {
    const target = path.join(output, ...name.split('/'))
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, content, { flag: 'wx' })
  }
  return {
    releaseId,
    archiveSha256: spec.archiveSha256,
    manifestSha256: spec.manifestSha256,
    fileCount: zipFiles.size,
    topologyCount: spec.topologyCount,
    caseCount: spec.caseCount,
  }
}

async function directoryExists(directory) {
  try {
    const stats = await (await import('node:fs/promises')).stat(directory)
    if (!stats.isDirectory()) fail('output path exists and is not a directory')
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function main() {
  try {
    const options = parseArguments(process.argv.slice(2))
    const result = await validateRelease({
      releaseId: options['--release-id'],
      inputDirectory: options['--input'],
      outputDirectory: options['--output'],
    })
    if (options['--github-output']) {
      const output = [
        `release_id=${result.releaseId}`,
        `archive_sha256=${result.archiveSha256}`,
        `manifest_sha256=${result.manifestSha256}`,
        `file_count=${result.fileCount}`,
        `topology_count=${result.topologyCount}`,
        `case_count=${result.caseCount}`,
      ].join('\n') + '\n'
      await writeFile(options['--github-output'], output, { flag: 'a' })
    }
    process.stdout.write(`${JSON.stringify({ ...result, mode: 'validated-only', solver_calls: 0 })}\n`)
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ error: 'release_validation_failed', message: error.message })}\n`)
    process.exitCode = 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main()
