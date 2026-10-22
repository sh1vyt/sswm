# Frontmatter 规范（v1）

本规范定义旧版 Markdown 语料迁移到 `content/legacy/` 后的元数据契约。机器可读版本见 [`content/_schema/frontmatter.schema.json`](../content/_schema/frontmatter.schema.json)。

## 文档结构

每个迁移后的文件由 YAML 子集格式的 frontmatter 块与原始正文组成：

```markdown
---
id: L-0001
title: 1分钟解读：幸运快3大小单双怎么玩
legacy_title: 1分钟解读：幸运快3大小单双怎么玩
source: 法务财经
published_year: 2026
slug: l-0001
status: review
risk_level: high
legacy_path: 1分钟解读：幸运快3大小单双怎么玩--法务财经.md
---

<原始正文，逐字节保留>
```

- frontmatter 必须位于文件首行，以 `---` 单独一行开始与结束。
- 仅支持 `key: value` 标量行；字段顺序固定为下表顺序；不接受未知字段。
- 结束分隔符之后的内容为正文，迁移过程不修改正文任何字符（包括 CRLF）。

## 字段定义

| 字段 | 类型 | 必填 | 生成规则 |
| --- | --- | --- | --- |
| `id` | string | 是 | 沿用 `content/manifest.json` 的清单 ID（`L-` + 至少 4 位数字）；无清单时按文件名排序生成 `L-0001` 起。 |
| `title` | string | 是 | 从旧文件名 `<title>--<source>.md` 提取并剥离开头年份前缀后的标题；不得为空。 |
| `legacy_title` | string | 是 | 旧文件名去掉 `.md` 后的完整词干，保留年份前缀，用于溯源。 |
| `source` | string | 是 | 旧文件名 `--` 后的来源标识；不得为空。 |
| `published_year` | integer \| null | 是 | 优先取文件名开头 `19xx/20xx` 年份；缺失时取正文 `更新时间` 的年份并记入复核报告；仍无法解析时写 `null` 并标记 `status: review`。 |
| `slug` | string | 是 | `id` 小写形式与标题 ASCII 词元拼接，如 `l-0001`；无 ASCII 词元时退化为 `<id-lowercase>`，保证唯一且满足 `^[a-z0-9]+(?:-[a-z0-9]+)*$`。 |
| `status` | enum | 是 | `draft` / `review` / `published` / `archived`。迁移默认 `archived`；存在缺失或冲突字段时为 `review`。未人工复核不得置为 `published`。 |
| `risk_level` | enum | 是 | `low` / `medium` / `high`，由关键词与链接信号加权判定，判定依据写入复核报告。 |
| `legacy_path` | string | 是 | 原始旧文件名（仓库根目录相对路径，安全 basename，不含路径分隔符）。 |

## 校验规则

1. 必填字段齐全且无额外字段；字符串字段非空并满足长度上限。
2. `published_year` 为 `1900..2100` 的整数或 `null`；为 `null` 时 `status` 必须为 `review`。
3. `slug` 仅包含小写字母、数字与连字符，且不以连字符开头或结尾。
4. `legacy_path` 必须是安全 Markdown basename（拒绝 `/`、`\`、`\0`、`.`、`..`）。
5. 文件名派生字段（`title`、`source`、`legacy_title`）必须与 `legacy_path` 一致，防止手工篡改造成溯源断链。

## 复核报告

迁移脚本将所有无法解析、推断或冲突的字段写入 `reports/frontmatter-migration.json`：

- `YEAR_MISSING`：文件名与正文均无年份，`published_year: null`。
- `YEAR_INFERRED_FROM_BODY`：年份由正文时间戳推断，需人工确认。
- `YEAR_FUTURE`：年份晚于运行年份，需人工确认（语料中存在 2027 年标题）。
- `YEAR_BODY_MISMATCH`：文件名年份与正文时间戳年份不一致。
- `RISK_SIGNAL`：命中风险关键词或外链，记录 `risk_level` 与命中信号。
- `INVALID_FILENAME`：旧文件名不符合 `<title>--<source>.md` 结构，跳过迁移并记入报告。
- `FRONTMATTER_INVALID`：目标文件已存在无法解析的 frontmatter，记入报告后不覆盖正文。

每条记录包含 `legacy_path`、`field`、`code`、`severity`、`message` 与可选的 `value`，便于逐条复核。

## 使用方式

```bash
node scripts/migrate-frontmatter/cli.mjs migrate --dry-run --json
node scripts/migrate-frontmatter/cli.mjs migrate
node scripts/migrate-frontmatter/cli.mjs verify --json
```

迁移以仓库根目录的原始文件为只读输入，将补全元数据后的副本写入 `content/legacy/`，因此 `content/manifest.json` 中记录的原文件校验和仍可用于核对根目录基线。
