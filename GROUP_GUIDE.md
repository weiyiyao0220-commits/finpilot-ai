# FinPilot AI 组员使用与部署指南

本文档给组员和评分老师使用。项目包含两种形态：

1. **完整源代码仓库**：用于本地运行、修改和提交作业。
2. **纯静态网页包**：用于 GitHub Pages，别人打开链接即可访问。

---

## 一、本地运行（组员开发用）

### Windows

第一次在新电脑上运行：

```bat
cd C:\path\to\finpilot-ai-github
py -m venv .venv
.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
cd frontend
npm.cmd install
cd ..
start.bat
```

以后只需：

```bat
start.bat
```

打开：

```text
http://127.0.0.1:5173/
```

### macOS / Linux

```sh
./setup.sh --skip-market
./start.sh
```

打开同样的 `http://127.0.0.1:5173/`。

> 本地地址只对当前电脑有效，别人不能通过 127.0.0.1 访问。

---

## 二、上传完整源代码到 GitHub

使用目录：`finpilot-ai-github`

这个目录已经排除了 `.venv`、`node_modules`、`dist`、数据库、日志和测试缓存，可以直接上传。

### 方式 A：Git 命令行

```bash
cd C:\Users\jizhh\Desktop\finpilot-ai-github
git init
git add .
git commit -m "FinPilot AI: robo-advisor demo with walk-forward validation"
git branch -M main
git remote add origin https://github.com/<你的账号>/<仓库名>.git
git push -u origin main
```

### 方式 B：GitHub 网页上传

1. 新建空仓库。
2. 打开 `finpilot-ai-github` 文件夹。
3. 把里面的内容拖到 GitHub 的 **Add file → Upload files**。
4. 提交。

---

## 三、让别人打开一个链接就能访问

老师和组员可以打开 [FinPilot AI 正式演示站](https://weiyiyao0220-commits.github.io/finpilot-demo/)，选择「以访客身份继续」。准备发布时，使用源码仓库生成的 `frontend/dist-browser` 目录。

这是已经构建好的纯静态网站，包含：

```text
index.html
.nojekyll
assets/
runtime/
finpilot.svg
```

### 推荐做法：单独的 GitHub Pages 仓库

1. 打开现有的 [finpilot-demo 仓库](https://github.com/weiyiyao0220-commits/finpilot-demo)。
2. 把 `frontend/dist-browser` 里的文件更新到仓库根目录，包括 `.nojekyll`、`assets` 和 `runtime`。
3. 进入仓库 **Settings → Pages**：
   - Source: **Deploy from a branch**
   - Branch: **main**
   - Folder: **/ (root)**
4. 保存，等待 1–2 分钟。

访问地址：

```text
https://<你的GitHub用户名>.github.io/<仓库名>/#/dashboard
https://<你的GitHub用户名>.github.io/<仓库名>/#/validation
```

例如原链接：

```text
https://weiyiyao0220-commits.github.io/finpilot-demo/#/dashboard
```

访客从工作台进入「策略验证」可查看滚动回测，也可以直接访问 `#/validation`。

### 注意

- 静态版第一次打开会下载约 40MB 的 Pyodide 运行时，可能需要十几秒。
- 不要用 `file://` 直接双击 `index.html`，浏览器会拦截 Worker。请用 GitHub Pages 或本地 HTTP 服务。
- 不要把完整源代码仓库直接当 Pages 站点：它的根目录没有 `index.html`。

### 本地预览静态包

```bat
py -m http.server 8080 --directory frontend\dist-browser
```

打开：

```text
http://127.0.0.1:8080/#/dashboard
```

---

## 四、修改代码后如何更新静态网页

在完整源代码目录运行：

```bat
.venv\Scripts\python.exe -m backend.scripts.build_browser_demo
```

生成：

```text
frontend/dist-browser
```

将生成的文件更新到 `finpilot-demo` 仓库，检查 GitHub Pages 构建成功后，从公开链接用访客身份跑一遍问卷、调仓和策略验证。

---

## 五、两个目录怎么选

| 目录 | 用途 | 是否包含源代码 |
|---|---|---|
| `finpilot-ai` 源码仓库 | 组员开发、在本地运行和提交课程作业 | 是 |
| `finpilot-demo` 发布仓库 | 通过 GitHub Pages 分发构建后的演示站 | 否，只有构建后的静态文件 |

组内共享代码用第一个；对外演示链接用第二个。
