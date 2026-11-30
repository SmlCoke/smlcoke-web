# Agent Work Standards

本文件适用于在本仓库内开展工作的 Agent。

## I. Repository Overview

本仓库保存 SmlCoke 个人网站的源码，使用 MkDocs 和 Material for MkDocs 构建静态网站。内容主要包括中文课程笔记、工程实践、工具指南、博客和浏览器应用。

| 路径 | 职责 |
| --- | --- |
| `README.md`、`README.zh-CN.md` | 网站背景、仓库结构和公开说明。 |
| `mkdocs.yml` | 导航、主题、Markdown extensions、plugins、hooks 和资源加载配置。 |
| `docs/` | 文章、图片、附件、CSS、JavaScript 和应用资源。 |
| `overrides/` | Material 模板覆盖，包括排版选择和评论组件。 |
| `scripts/` | 构建 hooks、内容维护脚本和对应测试。 |
| `site/` | 本地构建产物，由 MkDocs 生成，已被 Git 忽略。 |
| `dev/` | 本地开发笔记和私有资料，已被 Git 忽略。访问规则见下文。 |

`main` 分支保存源码，`gh-pages` 分支保存已发布的静态站点。

- GitHub 仓库地址：`https://github.com/SmlCoke/smlcoke-web`
- 网站地址为 `https://smlcoke.com/`。

开发时修改 `main` 分支中的源码，由 MkDocs 工具生成产物。

## II. Basic Scope and Guidelines for Revisions

**Agent 在本仓库中工作时的基本行为准则**：

- **Git 检测**：开始修改前检查 `git status --short`，识别用户已有的修改和未跟踪文件。保留这些内容，在其基础上完成当前任务。
- **文件阅读**：按任务需要阅读根目录 README、`mkdocs.yml` 和相关源码。定位到目标后读取对应文章或脚本，避免遍历全部 `index.md`。
- **修改程度**：复用现有目录、配置、工具和实现，优先做能完整解决问题的最小改动。
- **文件写作**：中文说明使用 UTF-8，关键词、专业术语、API、命令和路径保留适合的英文原文。编辑时尽量保持现有换行、缩进和写作风格。
- **危险命令**：`commit`、`push`、`mkdocs gh-deploy`、`git reset --hard`、`git clean -fdx`、Git 历史重写、强制推送、批量覆盖或删除等操作，按用户明确授权执行。
- **命令优先级**：用户发送的 prompt 优先级高于本文件。当发生冲突时，遵循用户的明确要求，并且告知用户与本文件的冲突之处。

## III. MkDocs Build and Runtime Environment

本机工作目录为 `D:\Project\Personal-Website\smlcoke-web`，使用 PowerShell 和 Conda `web` 环境。MkDocs 及 Python 维护脚本统一使用该环境的解释器。

本机 conda 环境未加入全局环境变量，在 PowerShell 中**需要使用对应 Python 解释器的绝对路径**。

```powershell
& D:\Anaconda\envs\web\python.exe -X utf8 -m mkdocs --version
& D:\Anaconda\envs\web\python.exe -X utf8 -m mkdocs serve
& D:\Anaconda\envs\web\python.exe -X utf8 -m mkdocs build --clean --strict
```

**MkDocs 编译环境使用的注意事项**：

- PATH 上的默认 `python` 可能属于其他环境。运行前确认实际解释器，依赖版本以 `scripts/requirements-web.txt` 为准，现有环境优先复用。
- `serve` 默认地址为 `http://127.0.0.1:8000/`，实际地址以日志为准。先检查已有预览进程和端口，复用或另选端口时说明所用地址。
- `serve` 使用 MkDocs 自身的临时输出目录。文章和 CSS 保存后通常会自动重建，修改 Python hook 后应重启预览以重新加载模块。
- 用户要求本地验收时，使用 `mkdocs serve` 相关命令并且保持预览服务运行，并提供具体页面链接。结束临时验证服务时，只停止本次任务启动的进程。
- 构建 hooks 会调用本地绘图工具。遇到缺图、依赖或工具错误时，定位实际原因并报告验证结果。

## IV. Execution Environment and Maintenance of Auxiliary Scripts

`scripts/` 文件夹是本仓库的辅助脚本库，用于存放各种自动化工具和钩子脚本。具体用法和参数见 [scripts/README.md](scripts/README.md)。命令通常从仓库根目录执行，脚本自己的路径参数规则以该脚本说明为准。

| 脚本 | 环境与调用方式 |
| --- | --- |
| `mkdocs_diagrams.py` | 由 MkDocs hooks 自动加载，使用 `web` 环境，调用外部 D2 和 Node.js 渲染 D2 / WaveDrom。 |
| `mkdocs_code_colors.py` | 由 MkDocs hooks 自动加载，使用 `web` 环境，处理代码块局部标红。 |
| `render_wavedrom.cjs` | 使用 PATH 中的 Node.js，由绘图 hook 调用，加载仓库外的 WaveDrom、JSON5 和 ONML。 |
| `webp_converter_safe.py`、`webp_converter.py` | 使用 `web` 环境和 Pillow，手工执行图片维护。 |
| `test_*.py` | 使用 `web` 环境，按修改涉及的功能运行对应测试。 |

绘图工具默认安装在 `D:\Tools\diagramming\`：

- D2 可执行文件为 `D:\Tools\diagramming\d2\d2-v0.9.0\bin\d2.exe`
- WaveDrom 依赖位于 `D:\Tools\diagramming\wavedrom\node_modules`。
- 工具根目录在 `mkdocs.yml` 的 `extra.diagrams.tools_dir` 中配置，其他路径覆盖方式见脚本说明。

**`scripts/` 目录的维护原则**：

- 除非用户明确要求，Agent 不应主动修改该目录下的脚本与文档
- 新增或修改脚本时，同步维护 `scripts/README.md` 中的用途、运行方式和必要的行为说明。
- Agent 负责按照用户要求修改、更新、测试和验证脚本的行为。脚本的正式使用由用户平时维护仓库时完成。Agent 不应在工作时主动运行 `scripts/` 下的脚本，除非满足如下情况之一：
    - 用户明确要求
    - 不破坏真实仓库数据的前提下，执行 `scripts/test_*.py` 进行功能验证
    - 获准进行构建或预览时，可以自动加载已登记的构建 hooks

## V. `dev/` and Private Notes

**除非用户明确要求，否则 Agent 没有必要阅读、搜索或修改 `dev/`**。

Agent 工作时，普通开发任务优先从未被 `.gitignore` 忽略的 README.md、配置文件和源码（脚本和 `docs/`）获得信息，全仓搜索也应遵守这个访问范围。只有当用户明确要求处理 `dev/` 中的开发笔记时，才按任务所需读取相关文件。

`dev/` 使用普通 Markdown 文件，每个子目录通过 `README.md` 维护索引。目录职责整理自 `dev/README.md`。

| 子目录 | 用途 |
| --- | --- |
| `runbooks/` | 当前有效的维护操作流程，包括构建部署、域名、体积控制和外部链接管理，**面向用户阅读** |
| `reference/` | 当前技术机制、写作与目录约定。优先更新同主题文件，**面向用户阅读** |
| `plan/` | 分阶段计划和执行、验收结果，**面向 Agent 使用** |
| `history/` | 历史过程和已落地方案，**面向 Agent 使用** |
| `sessions/` | 与 AI 协作时的 prompts 和对话记录 |
| `private/` | 仅本地保存的私有资料 |
| `drafts/` | 尚未公开发布的文章和素材草稿 |

**`dev/` 目录的维护原则**：

- 除非用户明确要求，否则 Agent 没有必要阅读、搜索或修改 `dev/`。
- 用户要求更新 `reference/`, `runbooks/` 时，先找同主题的已有文件。如果有同主题文件，则在已有文件基础上更新；如果没有同主题文件，则按照编号顺次新增文档；也可由用户明确指明修改哪个文件。新增文件后同步所在子目录的 `README.md`。
- 用户要求更新 `history/` 时，
    - 由用户明确指明修改哪个文档或者新增文档，Agent 不得擅自猜测。
    - 如需新增文档，则文档标题需要注明日期和内容概括；正文要写清日期、实现、验证及验收状态。
    - `history/`文件夹 里的旧路径和命令用于追溯，当前操作以实际源码、环境和有效说明为准。
- `dev/` 整体被 `.gitignore` 忽略，需要独立备份。保留该忽略规则，不将私有资料复制进公开的 `docs/`、提交内容或站点产物。
- Agent 只需要按照用户明确要求阅读或者修改 `runbooks`, `reference`, `history`, `plan`。其余目录（`sessions/`, `private/`, `drafts/`）由用户自行管理。

## VI. Content, Navigation, and Styling

- 普通笔记采用 `<topic>/index.md`，图片与附件放在相邻 `assets/`。博客沿用现有的日期和发布结构。
- 新增或移动文章时，按任务需要同步 `mkdocs.yml` 的 `nav` 和相关链接。有主页的分区，将该分区 `index.md` 作为第一个直接子项，具体组织可参考当前导航中的相邻分区。
- 路径和 URL 是站点对外链接的一部分。重命名、移动和导航调整时检查引用，尤其注意大小写、下划线与连字符。
- 位图按现有规则在本地维护并随站点发布，源码分支忽略 WebP、PNG、JPEG 等格式。SVG 和 ICO 继续跟踪，构建前核对所需本地资源。
- 基础样式位于 `docs/stylesheets/extra.css`。阅读版覆盖位于 `docs/stylesheets/typography-reading.css`，由 `overrides/main.html` 根据全站 `extra.typography` 和页面 `typography` 选择加载。
- 修改 CSS 或 JavaScript 时同步检查对应加载链接的查询版本。阅读版 CSS 的版本在 `overrides/main.html`，其他自定义资源通常在 `mkdocs.yml`。
- 页面 JavaScript 初始化应兼容 `navigation.instant`，沿用现有 `document$` 生命周期和重复初始化处理。代码块标红应保留语法高亮、行号节点与复制内容。

## VII. Validation and Delivery

- 修改文章、导航、模板或构建逻辑后，按影响范围进行 MkDocs 构建检查。样式和交互还需在相关页面预览，检查深浅主题、目标视口和即时导航。
- 仅修改仓库说明或 `dev/` 笔记时，检查内容、链接和 Markdown 结构即可。
- 交付时简要说明改动文件、验证结果、预览地址，以及需要用户确认的实现取舍或尚未解决的问题。
