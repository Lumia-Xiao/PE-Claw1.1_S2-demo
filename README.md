# PE-Claw S2 电力电子拓扑演示

在线浏览 22 种电力电子拓扑和 27 个预计算案例，无需登录或安装软件。每个详情页提供电路图、参数、波形、器件应力和模型说明，并可下载原始案例 JSON。

[**打开 S2 全拓扑网页版**](https://lumia-xiao.github.io/PE-Claw1.1_S2-demo/) · [查看 v4 Release](https://github.com/Lumia-Xiao/PE-Claw1.1_S2-demo/releases/tag/s2-all-topologies-v4) · [反馈问题](https://github.com/Lumia-Xiao/PE-Claw1.1_S2-demo/issues)

## 展示范围

| 类别 | 拓扑 | 案例 |
| --- | ---: | ---: |
| DC-DC 变换器 | 12 | 16 |
| AC-DC 整流与 PFC | 6 | 7 |
| DC-AC 逆变器 | 4 | 4 |
| **合计** | **22** | **27** |

网页仅展示预计算结果。公开内容包括 HTML、CSS、JavaScript、SVG 和案例数据。Python 求解器与计算源码保留在私有仓库。

## 版本与离线下载

当前公开版本为 `s2-all-topologies-v4`。固定网页版链接跟随当前部署，[站点版本记录](https://lumia-xiao.github.io/PE-Claw1.1_S2-demo/site-release.json)显示实际运行版本。[各版本 Release](https://github.com/Lumia-Xiao/PE-Claw1.1_S2-demo/releases)保留对应的离线 ZIP 和 SHA-256 校验文件。

下载当次 Release 的 ZIP，校验 SHA-256 后解包。在解包目录启动本机 HTTP 服务，再打开 [http://127.0.0.1:8787/](http://127.0.0.1:8787/)。

```shell
python -m http.server 8787 --bind 127.0.0.1
```

报告网页问题时，请附上拓扑、案例、站点版本和复现步骤。请勿附带私有设计输入或凭据。

## 维护者

在 [Actions](https://github.com/Lumia-Xiao/PE-Claw1.1_S2-demo/actions/workflows/deploy-pages.yml) 从 `main` 运行 **Validate and deploy static S2 release**，选择已登记的版本。关闭 **Deploy** 时只验证，不上传 Pages 产物。验证任务按固定摘要取回加密暂存包，校验归档、清单、发布记录和逐文件哈希。普通推送不触发部署。

默认验证通过后，显式启用 **Deploy** 才会部署校验后的静态站点。匿名验收完成后公开对应 Release。新增版本应使用独立 release ID 并保留已发布附件原样。

校验器专项命令为 `node --test tests/validate-release.test.mjs`。
