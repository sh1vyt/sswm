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

