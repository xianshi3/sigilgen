# 快速上手：生成第一个 SVG 标志

准备好 Git、Node.js 22.12 或更高版本，以及 pnpm 9.15.9。打开终端，下载并构建项目：

```sh
git clone https://github.com/xianshi3/sigilgen.git
cd sigilgen
pnpm install
pnpm build
node dist/cli.js --name "Acme" --keywords "tech, minimal" > acme.svg
```

用浏览器打开当前目录中的 `acme.svg` 即可查看标志。把 `Acme` 换成自己的品牌名，修改关键词，再运行最后一行即可生成新图。以下命令均从仓库根目录运行。

## 在浏览器中打开 Studio

```sh
pnpm --dir apps/web install
pnpm --dir apps/web dev
```

打开终端显示的本地地址（通常是 `http://localhost:5173`）。保持终端运行，在页面中输入品牌名和关键词，选择喜欢的方案后导出 SVG。按 Ctrl+C 可停止开发服务器。

## 运行桌面版

先安装上一步的 Studio 依赖，再运行：

```sh
pnpm --dir apps/desktop install
pnpm --dir apps/desktop dev
```

Electron 会打开独立窗口。也可以从[发布页面](https://github.com/xianshi3/sigilgen/releases)下载适合自己系统的桌面版。

## 把生成器接入 MCP 客户端

```sh
pnpm --dir apps/mcp install
pnpm --dir apps/mcp build
```

以 Claude Desktop 为例，把下面的 `sigilgen` 条目加入客户端配置中的 `mcpServers`。将示例路径替换为刚才克隆的仓库的绝对路径，然后重启客户端。

```json
{
  "mcpServers": {
    "sigilgen": {
      "command": "node",
      "args": ["/absolute/path/to/sigilgen/apps/mcp/dist/index.js"]
    }
  }
}
```

在客户端的工具列表中找到 Sigilgen，然后试着输入「为 Acme 生成一个简洁的科技品牌标志」。

## 在 OpenCode 中使用插件

从[插件发行页](https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1)下载并解压 `Sigilgen-OpenCode-Plugin-0.1.0.zip`。将解压目录的绝对路径加入 `opencode.jsonc` 的 `plugins` 数组：

```json
{
  "plugins": ["/absolute/path/to/sigilgen-opencode-plugin-0.1.0"]
}
```

重启 OpenCode，在会话中输入 `/sigilgen` 开始设计。插件会注册本地 MCP 服务。

更多资料见[英文 README](../README.md)、[引擎设计](design/001-logo-engine-architecture.md)和[项目路线图](../ROADMAP.md)。
