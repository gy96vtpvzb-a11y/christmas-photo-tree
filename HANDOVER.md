# 圣诞照片树 · 交接说明（给接手的 AI）

先读 README.md，那里有完整结构、规则、踩过的坑和历次验收记录。

## 这是什么
- 可编辑分享站：https://christmas-tree.christmas-photo-tree.workers.dev/
- Cloudflare Worker `christmas-tree` + R2 桶 `christmas-photo-tree`（binding 名 BUCKET）
- index.html 是全部前端（聚合挂卡透视 / 散开星河椭圆轨道 / 流星 / 手势 / 编辑 / 分享），worker.js 是 API，deploy.py 是部署脚本（无密钥，用 Cloudflare 账号授权操作），defaults/ 是 12 张默认图，test_share.py 是接口往返测试。
- original-tree-upload.html 是用户最初提供的原版树代码，聚合形态以它为准，不要改成金色或简化版。
- static-version.html 是无编辑功能的静态单文件版（默认图内嵌），与分享站视觉一致。

## 当前状态（2026-12-14）
- 分享站已定版，用户确认非常好。生成分享链接 = 同一站存一份照片配文生成 ?s=<id> 新链接，不覆盖原版，30 天过期，单图约1.5MB、总量约8MB，浏览器压缩长边1600/质量85%。
- 免费域名 christmas-photo-tree.eu.org 已提交 eu.org 申请待人工审核（可能数周）；Cloudflare zone 已添加 pending。审核通过后把 Worker 绑定该域名。workers.dev 在国内可能需翻墙，这是申请域名的原因。
- 作品借鉴了抖音博主，不是原创，介绍时如实说明，再讲用户加入的照片挂树、散开星河、手势、可编辑分享。

## 不能丢的细节
- 聚合：银白原版树，12 张拍立得细绳挂树，始终全部显示，正/侧/背真实透视，背面素白卡压暗罩雾被遮挡，背向不可点、朝前点开。
- 散开：平视星河，中心单核靠星辰聚集自然变亮（不要单纯调亮度参数），照片扁椭圆轨道均匀角度、上下交错、深度遮挡，约60秒一圈顺时针。
- 流星只从左往右；手机竖屏树放大、极光贴顶、冰面延伸到底；桌面版不要被手机适配带偏。
- 手势：张开散开、握拳聚合、拇指食指捏合随机抽未看过照片放大、松开放回，看完提示点右上角重播重置；摄像头只在本机处理，预览只显示骨骼简笔。
- 改任何版本都要和定版一致，以现有代码为基底改，不要手写简化版；交付前桌面+手机竖屏都看动画播完的最终帧。
- Worker 返回 gzip 内容时不要手动设 content-encoding 头（会被边缘剥掉导致满屏乱码），用 DecompressionStream 解压后返回纯 HTML。

注：本仓库未包含 defaults/ 的 12 张默认图原文件（图片二进制），但 static-version.html 内已 base64 内嵌这 12 张图，可从中提取；线上 R2 的 site/default/ 也有。代码本身完整。
