import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { deflateRawSync } from 'node:zlib'

import { validateRelease } from '../scripts/validate-release.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function zip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, contentValue] of entries) {
    const filename = Buffer.from(name, 'utf8')
    const content = Buffer.from(contentValue)
    const compressed = deflateRawSync(content, { level: 6 })
    const crc = crc32(content)
    const local = Buffer.alloc(30 + filename.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(content.length, 22)
    local.writeUInt16LE(filename.length, 26)
    filename.copy(local, 30)
    locals.push(local, compressed)

    const central = Buffer.alloc(46 + filename.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x0314, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(content.length, 24)
    central.writeUInt16LE(filename.length, 28)
    central.writeUInt32LE((0o100644 * 0x10000) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    filename.copy(central, 46)
    centrals.push(central)
    offset += local.length + compressed.length
  }
  const centralBytes = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralBytes.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBytes, end])
}

function crc32(bytes) {
  let value = 0xffffffff
  for (const byte of bytes) {
    value ^= byte
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
  }
  return (value ^ 0xffffffff) >>> 0
}

async function createFixture(root, { mutateFileList = false, unsafePath = false, badPackage = false } = {}) {
  const releaseId = 'demo-release-v1'
  const input = path.join(root, 'input')
  const output = path.join(root, 'output')
  await mkdir(input, { recursive: true })
  const packageDocumentBytes = Buffer.from('{"files":[{"path":"viewer.js","bytes":5,"sha256":"' + digest(Buffer.from('view!')) + '"}]}\n')
  const packageHash = badPackage ? '0'.repeat(64) : digest(packageDocumentBytes)
  const manifest = {
    release_id: releaseId,
    topologies: [{
      topology_id: 'buck_demo', artifact_path: 'buck/v1', package_sha256: packageHash,
      route: 'topologies/buck-demo/', category: 'DC-DC',
    }],
  }
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`)
  const indexBytes = Buffer.from('<h1>Static demo</h1>\n')
  const receipt = {
    release_id: releaseId,
    manifest_sha256: digest(manifestBytes),
    topology_count: 1,
    case_count: 1,
    packages: [{
      topology_id: 'buck_demo', route: 'topologies/buck-demo/', category: 'DC-DC',
      package_sha256: packageHash,
    }],
  }
  const receiptBytes = Buffer.from(`${JSON.stringify(receipt)}\n`)
  const packagePath = 'topologies/buck-demo/package.json'
  const files = [
    { path: 'index.html', bytes: indexBytes.length, sha256: digest(indexBytes) },
    { path: 'site-release.json', bytes: receiptBytes.length, sha256: digest(receiptBytes) },
    { path: packagePath, bytes: packageDocumentBytes.length, sha256: digest(packageDocumentBytes) },
  ]
  if (mutateFileList) files[0].sha256 = '0'.repeat(64)
  const entries = [
    [unsafePath ? '../index.html' : 'index.html', indexBytes],
    ['site-release.json', receiptBytes],
    [packagePath, packageDocumentBytes],
  ]
  const archiveBytes = zip(entries)
  const publication = {
    release_id: releaseId,
    manifest: { sha256: digest(manifestBytes) },
    archive: { sha256: digest(archiveBytes), compressed_size_bytes: archiveBytes.length, expanded_size_bytes: files.reduce((sum, row) => sum + row.bytes, 0) },
    site_receipt: { path: 'site-release.json', sha256: digest(receiptBytes) },
    file_count: files.length,
    files,
    topology_count: 1,
    case_count: 1,
    topologies: manifest.topologies,
  }
  const publicationBytes = Buffer.from(`${JSON.stringify(publication)}\n`)
  await writeFile(path.join(input, `${releaseId}.json`), manifestBytes)
  await writeFile(path.join(input, `${releaseId}-publication.json`), publicationBytes)
  await writeFile(path.join(input, `${releaseId}.zip`), archiveBytes)
  await writeFile(path.join(input, `${releaseId}.zip.sha256`), `${digest(archiveBytes)}  ${releaseId}.zip\n`)
  return {
    releaseId,
    input,
    output,
    releaseSpecs: {
      [releaseId]: {
        manifestSha256: digest(manifestBytes),
        publicationSha256: digest(publicationBytes),
        archiveSha256: digest(archiveBytes),
        fileCount: files.length,
        topologyCount: 1,
        caseCount: 1,
      },
    },
  }
}

function validateFixture(fixture, releaseId = fixture.releaseId) {
  return validateRelease({
    releaseId,
    inputDirectory: fixture.input,
    outputDirectory: fixture.output,
    releaseSpecs: fixture.releaseSpecs,
  })
}

test('validates a registered release and extracts only recorded site files', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 's2-pages-valid-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const fixture = await createFixture(root)
  const report = await validateFixture(fixture)
  assert.equal(report.releaseId, fixture.releaseId)
  assert.equal(report.fileCount, 3)
  assert.equal(await readFile(path.join(fixture.output, 'index.html'), 'utf8'), '<h1>Static demo</h1>\n')
})

test('rejects unknown IDs and staging directories with extra assets', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 's2-pages-ids-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const fixture = await createFixture(root)
  await assert.rejects(validateFixture(fixture, 'https://attacker.invalid/release'), /not registered/)
  await writeFile(path.join(fixture.input, 'unexpected.txt'), 'extra')
  await assert.rejects(validateFixture(fixture), /missing or extra assets/)
})

test('rejects a changed archive member against the file inventory', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 's2-pages-hash-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const fixture = await createFixture(root, { mutateFileList: true })
  await assert.rejects(validateFixture(fixture), /does not match the publication record/)
})

test('rejects ZIP path traversal before extraction', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 's2-pages-traversal-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const fixture = await createFixture(root, { unsafePath: true })
  await assert.rejects(validateFixture(fixture), /unsafe archive path/)
  await assert.rejects(stat(fixture.output), { code: 'ENOENT' })
})

test('rejects a site package that disagrees with the manifest', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 's2-pages-package-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const fixture = await createFixture(root, { badPackage: true })
  await assert.rejects(validateFixture(fixture), /site package hash mismatch/)
  await assert.rejects(stat(fixture.output), { code: 'ENOENT' })
})
