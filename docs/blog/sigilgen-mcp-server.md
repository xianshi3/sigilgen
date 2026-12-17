# 给生成器装上 MCP：把确定性接进对话

> Sigilgen MCP Server 的设计笔记——4 个工具、6 个资源、0 个新决策。

## 一、问题不是“让 AI 画 logo”

让模型直接写 SVG 画一个 logo，结果通常不太能用。原因很简单：语言模型擅长表达意图，不擅长精确坐标。它会给你一个“看起来像 logo”的东西，但圆不完全同心，字距靠猜，换一次生成又是另一套几何。

Sigilgen 恰好相反。它是一个离线、确定性的平面几何 SVG 生成器：输入品牌名和关键词，由一份人工整理的 JSON 知识库（下称“brain”）决定情绪、引擎、字体、配色和图形，输出 1–6 个概念。同样的输入，永远得到同样的字节。它擅长坐标，不擅长对话。

所以 MCP Server 要解决的不是“生成”，而是**接缝**：让模型负责意图，让生成器负责几何。

这个定位决定了后面所有的设计取舍。

## 二、适配器，不是第二套生成器

`apps/mcp` 里没有第二份 brain，没有第二套路由，也没有“给 MCP 特调”的引擎。工具处理函数做的事情只有三件：校验参数、调用库、把结果包成 MCP content。

```ts
async function generate({ format, outputDir, ...config }) {
  let logos: LogoResult[]
  try {
    logos = generateLogos(config as GenerateOptions)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      isError: true,
      content: [{ type: 'text', text: `Sigilgen could not generate a logo: ${message}` }],
    }
  }
  // …格式化为 text / image content blocks
}
```

这里没有缓存、没有会话状态、没有“上次那个概念”。同一组参数调用两次，返回的字符串完全相等——测试就是这么断言的：

```ts
const args = { name: 'Northwind Coffee', keywords: 'coffee, artisan', seed: 7 }
const first = await client.callTool({ name: 'generate_logo', arguments: args })
const second = await client.callTool({ name: 'generate_logo', arguments: args })
expect(texts(first)).toEqual(texts(second))
```

为什么坚持这一点？因为一旦适配器开始“帮忙”，比如补一个默认色、按客户端调整字号，确定性的承诺就断了。用户复现不了两分钟前看到的图，bug 报告也就无法复现。适配器的价值在于**不增加变量**。

## 三、工具设计：少而深

最终只暴露 4 个工具：

| 工具            | 职责                                               |
| --------------- | -------------------------------------------------- |
| `generate_logo` | 生成 1–6 个概念，返回 SVG 或 JSON 摘要，可选写文件 |
| `import_logo`   | 跑一次生成器，把结果转成可编辑的 scene             |
| `render_scene`  | 按显式 scene 文档绘制，返回 SVG 和/或 PNG          |
| `list_options`  | 按目录返回引擎、配色、字体、图形、情绪的 id        |

没有 `create_logo` / `add_shape` / `move_element` / `export_png` 这一串“细粒度工具”。原因有两个。

第一，工具调用的往返成本很高。生成 3 个概念本来是一次纯函数调用，拆成“建画布 → 加形状 → 导出”只会把一次调用变成四次，还多出三个可能失败的中间态。

第二，细粒度工具必然引入服务端状态。而 MCP 会话可能被压缩、被重启、被另一个客户端接管。状态一旦存在服务端，“继续编辑刚才那个图”就变成了一个不可靠的假设。

所以签名宁可深一点，调用宁可少一点。`generate_logo` 的参数覆盖了 `name`、`keywords`、`brief`、`engine`、`palette`、`font`、`icon`、`seed`、`size`、`variations`、`background`、`preferences`、`format`、`outputDir`。模型读一遍 schema 就知道全部能力，不需要在多个工具之间拼装流程。

## 四、让模型“看见”结果

这是 MCP 和普通 CLI 最不一样的地方：**返回值是给模型看的内容，不只是给程序解析的数据。**

SVG 是文本，模型能读，但它“看不见”一个 mark。返回一堆 `<path d="M…">`，模型无法判断这个图形是偏左、太挤，还是根本不像。于是 `render_scene` 和 `import_logo` 默认返回两类 content block：SVG 文本，加上一张 PNG 预览图。

```ts
// PNG 走可选的 sharp；失败也不影响 SVG
async function scenePreview(svg, size) {
  try {
    const result = await rasterise(svg, { size })
    return { png: result.data, note: null }
  } catch (error) {
    const message =
      error instanceof RasterSupportError
        ? 'PNG preview needs the optional dependency "sharp"; the SVG is still valid.'
        : `PNG preview failed: ${String(error)}`
    return { png: null, note: message }
  }
}
```

这里有两个刻意的选择。

- **PNG 是增强，不是前提。** 根包保持零运行时依赖，`sharp` 只是可选依赖。装不上就退化成“只有 SVG + 一句说明”，而不是让整个工具调用失败。
- **说明要写给模型看。** 错误信息不是堆栈，而是“这个字段意味着什么、还能怎么办”。模型读到 `concept 3 has no drawable paths`，下一轮就知道该换参数，而不是原样重试。

## 五、目录：resources 优先，tool 兜底

生成器接受的是**受控词表**：11 个引擎、34 套配色、15 个字体、73 个图形、35 条情绪规则。模型如果凭空写一个 `palette: "dark-blue"`，调用就会失败。

MCP 提供了 resources，正好适合放这种“只读、可缓存、不需要每次调用都付费”的内容。于是有 6 个资源：

```text
sigilgen://options/engines
sigilgen://options/palettes
sigilgen://options/fonts
sigilgen://options/icons
sigilgen://options/moods
sigilgen://scene/schema
```

`options/*` 返回 brain 里的完整目录，包括 tags、权重、情绪到配色/字体/图形的映射；`scene/schema` 返回 scene 的语法、公共字段和一份可运行示例。客户端支持 resources 时，模型可以按需读取；不支持时，还有 `list_options` 这个工具作为等价入口。

还有一个容易忽略的细节：**server instructions 本身是提示词工程**。

```ts
const instructions =
  '…Read list_options (or the sigilgen://options/* resources) before pinning an ' +
  'engine, palette, font or pictogram id, so the value you pass is one the generator actually knows.'
```

这不是客套话。模型最常见的失败模式不是“不会画”，而是“自信地传了一个不存在的 id”。把“先查再传”写进握手信息，比在每次工具报错后纠正更省一轮往返。

## 六、无状态：把编辑对象交给调用方

真正的设计难点在 `import_logo` 和 `render_scene` 之间。

如果按常规思路，会做一套“场景编辑 API”：`add_rect`、`update_element`、`delete_element`，服务端保存一个 scene id。听起来自然，实际上很脆：会话一断，scene 就没了；两个客户端并发，谁也不知道谁在改哪一版；同一串操作重放，也不保证得到同一张图。

Sigilgen 的选择是：**scene 是一个值，不是服务端对象。**

```text
generate_logo  → 概念 A（SVG + 元数据）
import_logo    → 概念 A 的 scene JSON（rect / path / text / icon 的有序数组）
（模型在对话里编辑这个 JSON）
render_scene   → 根据 scene 重新绘制
```

`import_logo` 的实现也刻意做得很薄：跑一次生成器，取第一个概念，调用 `sceneFromLogo`。后者只解析生成器已知的固定形状——一个可选的整幅背景 `<rect>`，加上顶层 `<path>`——不引入通用 XML 解析器，也不依赖生成器当前的随机流：

```ts
const scene = sceneFromLogo(logo, config.name) // 视图尺寸来自 viewBox，palette/font 来自结果元数据
```

这样做的好处是，scene 一旦交给模型，它就完全属于对话：可以存进仓库、贴进 issue、在下一轮原样传回。`render_scene` 不记得上一次画了什么，也不需要记得。

代价是 scene 文档会稍长一些，但换来的是可复现、可版本化、可跨客户端。对一个“确定性”工具来说，这笔交易很划算。

## 七、Schema 是接口文档，也是安全边界

工具参数用 Zod 定义。它同时承担三个角色：给模型看的 JSON Schema、运行时的类型校验、以及输入边界。

例如 scene 的元素是一个 discriminated union，九种类型各自约束：

```ts
const POLYGON_ELEMENT = z.object({
  type: z.literal('polygon'),
  points: z
    .array(z.tuple([z.number(), z.number()]))
    .min(3)
    .max(SCENE_MAX_POINTS),
  ...ELEMENT_COMMON,
})
```

上限不是随手写的：scene 最多 256 个元素，多边形最多 256 个顶点，画布 16–4096，文本最多 200 字符，`path` 只接受 `M/L/C/Z` 的安全绝对路径。颜色可以是十六进制、CSS 颜色名，或 `primary` / `secondary` / `accent` / `highlight` / `background` 这样的配色角色——角色必须伴随 `palette` id 才能解析。

这些约束有双重作用。对模型，它们是可读的接口说明（每个字段都有 `.describe()`）；对服务端，它们是拒绝畸形输入的第一道门。

第二道门在序列化器：品牌名和关键词是攻击者可控的，输出必须转义属性里的引号、`<`、`&` 和 `url(`；生成的 SVG 只允许平面图元，不允许 `<script>`、`on*` 事件、渐变、滤镜、遮罩、`clipPath`、`pattern`、`image`、`foreignObject`。这条规则对生成器和 scene 渲染器同样生效，不因为“是 AI 传来的”就放宽。

第三道门是文件写入：只有显式传入 `outputDir` 才会落盘，文件名由品牌名归一化成小写 ASCII 加连字符，和 CLI 的命名规则一致。默认路径是“什么都不写”。

## 八、确定性要能被断言

“确定性”很容易变成一句口号。这里的做法是把它变成协议层的测试：

- 同一组参数连续调用两次，所有 text block 必须逐字节相等；
- scene 渲染同样如此，`format: 'svg'` 下两次结果完全一致；
- 测试跑的是真实 MCP 会话，不是直接调用处理函数。

实现层面还有几条硬规则：不用 `Date.now()`、`Math.random()`、`crypto.randomUUID`，不做 locale 敏感比较，数字统一格式化，按键排序后再选索引。随机性只来自 `SeedResolver` 对 `name + keywords + seed` 的哈希流。

这意味着“seed: 7 的 Northwind Coffee”在任何机器、任何时间、任何客户端里都是同一张图。对博客配图、设计评审、回归测试来说，这比“每次都有新灵感”有用得多。

## 九、stdout 只属于协议

stdio MCP 服务器有一个非常安静的坑：协议走 stdout，以换行分隔的 JSON-RPC 传输。任何一句 `console.log('debug')` 都会插进协议流，轻则客户端解析失败，重则整个会话卡死，而且报错信息通常和真正的原因无关。

所以入口文件只做两件事，注释里也写死了这条纪律：

```ts
async function main(): Promise<void> {
  const server = createServer()
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

main().catch(error => {
  console.error('sigilgen-mcp failed to start:', error) // 诊断只走 stderr
  process.exit(1)
})
```

所有日志、警告、失败原因都走 stderr。这条规则看起来琐碎，但它是“能跑”和“偶尔莫名其妙断线”的分界线。

## 十、依赖与构建：根包零依赖，MCP 包自带

Sigilgen 根库的 `dependencies` 是 `{}`，这是硬约束。MCP 包是另一个部署面，所以它有自己的 `package.json`、锁文件和依赖：官方 `@modelcontextprotocol/sdk` 和 `zod`。React、Electron 之类的东西也不会反向渗进 `src/`。

但这里有一个真实的工程陷阱：MCP 包通过 `link:../..` 引用**构建后的**根包。库改了、没重新 `pnpm build`，MCP 服务器跑的还是旧 `dist/`。症状是“代码明明改了，行为没变”。

所以流程必须写清楚：

```bash
pnpm install
pnpm build                 # 根库先构建
pnpm --dir apps/mcp install
pnpm --dir apps/mcp build
pnpm --dir apps/mcp start
```

CI 也是分开的：根 `pnpm run check` 不覆盖 `apps/mcp`，MCP 有自己的 `lint + format:check + typecheck + test + build`。多包仓库里，“一个总闸门”往往是幻觉，分开反而诚实。

## 十一、测试：走真实协议，而不是 mock 处理函数

MCP 的价值在协议边界上，测试也应该在边界上。做法是用 SDK 的 `InMemoryTransport` 把真实的 server 和真实的 client 连起来：握手、`tools/list`、`tools/call`、schema 拒绝、文件输出、resource 读取，全部走客户端会走的那条路径。

```ts
const server = createServer()
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
await server.connect(serverTransport)

const client = new Client({ name: 'sigilgen-test', version: '1.0.0' })
await client.connect(clientTransport)
```

没有子进程，所以快；但协议、校验和结果封装都是真的。20 个测试覆盖了几类关键行为：

- 握手后工具名和必需参数正确；
- 非法参数（如 `variations: 9`）返回错误而不是抛异常；
- 品牌名全是符号时给出可读的拒绝信息；
- 重复调用字节一致；
- `outputDir` 真的写出 `northwind-coffee-1.svg`；
- 六个 resource 的 URI 与内容类型正确；
- scene 语法资源里带可运行示例。

其中一个细节值得单独说：**错误要作为工具结果返回，而不是让处理函数抛出。** 抛出会变成协议层错误，模型只看到一句“tool failed”；返回 `isError: true` 加一段文本，模型能读到“缺了哪个字段”，并在下一轮自己修好。

## 十二、接进客户端

Claude Desktop 的 `claude_desktop_config.json`，或 Cursor 的 `.cursor/mcp.json`：

```json
{
  "mcpServers": {
    "sigilgen": {
      "command": "node",
      "args": ["<repo>/apps/mcp/dist/index.js"]
    }
  }
}
```

没有客户端也能验证。直接往 stdin 喂三行 JSON-RPC：

```bash
node dist/index.js <<'EOF'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"shell","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"generate_logo","arguments":{"name":"Vela","engine":"halftone","variations":2}}}
EOF
```

这一步在开发时非常有用：它把“客户端配置问题”和“服务器问题”分开了。

## 十三、可以复用的几条原则

如果要把这套做法抽象出来，大概是这七条：

1. **适配器不要分叉。** 同一个 brain、同一条管线、同一份字节。协议层只做翻译。
2. **工具少而深。** 一次调用能完成的事，不要拆成有状态的四步。
3. **返回模型能感知的东西。** 文本给它结构，图片给它判断；两者都给，比只给 SVG 强。
4. **目录用 resources，工具做兜底。** 只读、可缓存、按需读取的内容，不该占用每次调用的预算。
5. **状态交给调用方。** scene 是值，不是服务端对象；这样才可复现、可粘贴、可版本化。
6. **schema 就是文档。** 字段描述写给模型看，边界写给自己看，错误信息写给下一轮看。
7. **确定性要能被断言。** 不是“我们很小心”，而是“同一调用两次，字节相等”这条测试一直绿着。

## 结语

MCP 最容易走偏的地方，是把它当成“给产品加一个 AI 入口”。但对这个项目来说，它更像一个插座：左边是模型的意图，右边是确定性的几何，中间不应该再长出一个会自己做决定的层。

Sigilgen 的 MCP Server 最终只有 4 个工具、6 个资源，代码量不大，真正花时间的是那些“不做”的决定——不做会话状态，不做细粒度编辑，不做第二套设计逻辑。做完之后，模型可以生成、可以看、可以改、可以重画，而每一次结果都还能被复现。

这大概就是一个确定性工具接入对话系统时，最舒服的姿态。
