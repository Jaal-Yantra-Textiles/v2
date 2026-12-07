package com.jyt.partner.assistant

/**
 * The little markdown the assistant writes — headings, bold, italic, inline
 * code, fenced code, bullet and numbered lists, links — parsed into a neutral
 * block/span model the chat screen draws with the app's typography. Anything
 * else stays as plain text, which is how an unsupported construct should
 * fail on a phone.
 */
object MiniMarkdown {

    data class Span(
        val text: String,
        val bold: Boolean = false,
        val italic: Boolean = false,
        val code: Boolean = false,
        val url: String? = null,
    )

    sealed interface Block {
        data class Paragraph(val spans: List<Span>) : Block
        data class Heading(val level: Int, val spans: List<Span>) : Block
        data class Bullets(val items: List<List<Span>>) : Block
        data class Numbered(val start: Int, val items: List<List<Span>>) : Block
        data class Code(val text: String) : Block
    }

    private val bulletRe = Regex("^\\s*[-*+]\\s+(.*)$")
    private val numberRe = Regex("^\\s*(\\d+)[.)]\\s+(.*)$")
    private val headingRe = Regex("^(#{1,6})\\s+(.*)$")

    fun parse(source: String): List<Block> {
        val blocks = mutableListOf<Block>()
        val lines = source.replace("\r\n", "\n").split('\n')
        var i = 0
        val paragraph = mutableListOf<String>()
        fun flush() {
            if (paragraph.isNotEmpty()) {
                blocks += Block.Paragraph(inline(paragraph.joinToString("\n")))
                paragraph.clear()
            }
        }
        while (i < lines.size) {
            val line = lines[i]
            when {
                line.trimStart().startsWith("```") -> {
                    flush()
                    val code = mutableListOf<String>()
                    i++
                    while (i < lines.size && !lines[i].trimStart().startsWith("```")) code += lines[i++]
                    blocks += Block.Code(code.joinToString("\n"))
                }
                line.isBlank() -> flush()
                headingRe.matches(line) -> {
                    flush()
                    val m = headingRe.find(line)!!
                    blocks += Block.Heading(m.groupValues[1].length, inline(m.groupValues[2].trim()))
                }
                bulletRe.matches(line) -> {
                    flush()
                    val items = mutableListOf<List<Span>>()
                    while (i < lines.size && bulletRe.matches(lines[i])) {
                        items += inline(bulletRe.find(lines[i])!!.groupValues[1])
                        i++
                    }
                    blocks += Block.Bullets(items)
                    continue
                }
                numberRe.matches(line) -> {
                    flush()
                    val start = numberRe.find(line)!!.groupValues[1].toIntOrNull() ?: 1
                    val items = mutableListOf<List<Span>>()
                    while (i < lines.size && numberRe.matches(lines[i])) {
                        items += inline(numberRe.find(lines[i])!!.groupValues[2])
                        i++
                    }
                    blocks += Block.Numbered(start, items)
                    continue
                }
                else -> paragraph += line
            }
            i++
        }
        flush()
        return blocks
    }

    /** Inline: `code`, **bold**, *italic* / _italic_, [text](url), bare https:// links. */
    fun inline(text: String): List<Span> {
        val out = mutableListOf<Span>()
        val buf = StringBuilder()
        var bold = false
        var italic = false
        fun emit() {
            if (buf.isNotEmpty()) {
                out += Span(buf.toString(), bold = bold, italic = italic)
                buf.setLength(0)
            }
        }
        var i = 0
        while (i < text.length) {
            val c = text[i]
            when {
                c == '`' -> {
                    val end = text.indexOf('`', i + 1)
                    if (end > i) {
                        emit()
                        out += Span(text.substring(i + 1, end), code = true)
                        i = end + 1
                        continue
                    }
                    buf.append(c)
                }
                text.startsWith("**", i) || text.startsWith("__", i) -> {
                    emit(); bold = !bold; i += 2; continue
                }
                (c == '*' || c == '_') && isEmphasisMarker(text, i, italic) -> {
                    emit(); italic = !italic
                }
                c == '[' -> {
                    val close = text.indexOf("](", i)
                    val end = if (close > i) text.indexOf(')', close + 2) else -1
                    if (close > i && end > close) {
                        emit()
                        out += Span(text.substring(i + 1, close), bold = bold, italic = italic, url = text.substring(close + 2, end).trim())
                        i = end + 1
                        continue
                    }
                    buf.append(c)
                }
                text.startsWith("https://", i) || text.startsWith("http://", i) -> {
                    var end = i
                    while (end < text.length && !text[end].isWhitespace() && text[end] != ')') end++
                    while (end > i && text[end - 1] in ".,;:!?") end--
                    emit()
                    val url = text.substring(i, end)
                    out += Span(url, bold = bold, italic = italic, url = url)
                    i = end
                    continue
                }
                else -> buf.append(c)
            }
            i++
        }
        emit()
        return out
    }

    /** `_` inside a word (snake_case ids) is not emphasis; `*` next to a space is a stray. */
    private fun isEmphasisMarker(text: String, i: Int, open: Boolean): Boolean {
        val prev = text.getOrNull(i - 1)
        val next = text.getOrNull(i + 1)
        return if (!open) {
            next != null && !next.isWhitespace() && (prev == null || !prev.isLetterOrDigit())
        } else {
            prev != null && !prev.isWhitespace() && (next == null || !next.isLetterOrDigit())
        }
    }
}
