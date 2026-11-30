"""Color selected code text while preserving SuperFences markup and copy text."""

from html import escape, unescape
from html.parser import HTMLParser
import re

from markdown.extensions import Extension
from markdown.postprocessors import Postprocessor
from mkdocs.exceptions import PluginError


class CodeColorParser(HTMLParser):
    """Collect edits to text nodes inside an explicitly marked code block."""

    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.line_offsets = [0] + [match.end() for match in re.finditer("\n", source)]
        self.replacements = []
        self.div_depth = 0
        self.in_code = False
        self.span_depth = 0
        self.line_depth = 0
        self.skip_depth = 0
        self.line_count = 0
        self.current_line = 0
        self.target_line = 0
        self.needle = ""
        self.pieces = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if not self.div_depth:
            if tag != "div" or "highlight" not in attrs.get("class", "").split():
                return
            if "data-red-text" not in attrs:
                return
            rule = attrs["data-red-text"] or ""
            line, separator, text = rule.partition(":")
            if not line.isdecimal() or int(line) < 1 or not separator or not text:
                raise ValueError(f'data-red-text={rule!r} 应为 "正整数行号:目标文字"')
            self.target_line = int(line)
            self.needle = text
            self.div_depth = 1
            self.line_count = 0
            self.pieces = []
            return

        if tag == "div":
            self.div_depth += 1
        elif tag == "code":
            self.in_code = True
        elif tag == "span" and self.in_code:
            self.span_depth += 1
            if attrs.get("id", "").startswith("__span-"):
                self.line_count += 1
                self.current_line = self.line_count
                self.line_depth = self.span_depth
            if "linenos" in attrs.get("class", "").split():
                self.skip_depth = self.span_depth

    def handle_endtag(self, tag):
        if not self.div_depth:
            return
        if tag == "div":
            self.div_depth -= 1
            if not self.div_depth:
                self.color_text()
        elif tag == "code":
            self.in_code = False
        elif tag == "span" and self.in_code:
            if self.span_depth == self.line_depth:
                self.current_line = 0
                self.line_depth = 0
            if self.span_depth == self.skip_depth:
                self.skip_depth = 0
            self.span_depth -= 1

    def handle_data(self, data):
        self.collect(data, len(data))

    def handle_entityref(self, name):
        self.collect_reference("&" + name)

    def handle_charref(self, name):
        self.collect_reference("&#" + name)

    def source_offset(self):
        line, column = self.getpos()
        return self.line_offsets[line - 1] + column

    def collect_reference(self, reference):
        end = self.source_offset() + len(reference)
        if self.source[end:end + 1] == ";":
            reference += ";"
        self.collect(unescape(reference), len(reference))

    def collect(self, text, raw_length):
        if self.in_code and self.current_line == self.target_line and not self.skip_depth:
            start = self.source_offset()
            self.pieces.append((start, start + raw_length, text))

    def color_text(self):
        if not self.line_count:
            raise ValueError('data-red-text 需要 pymdownx.highlight 的 line_spans: __span')
        if self.target_line > self.line_count:
            raise ValueError(f"data-red-text 行号 {self.target_line} 超出代码块的 {self.line_count} 行")
        text = "".join(piece[2] for piece in self.pieces)
        matches = list(re.finditer(re.escape(self.needle), text))
        if not matches:
            raise ValueError(f"data-red-text 在第 {self.target_line} 行未找到 {self.needle!r}")

        # Match decoded text across syntax tokens and entities, then edit only
        # the affected text nodes. Original tags and every code character survive.
        position = 0
        for start, end, piece in self.pieces:
            overlaps = [(max(match.start() - position, 0), min(match.end() - position, len(piece)))
                        for match in matches
                        if match.start() < position + len(piece) and match.end() > position]
            if overlaps:
                parts = []
                cursor = 0
                for left, right in overlaps:
                    parts.append(escape(piece[cursor:left], quote=False))
                    parts.append('<span class="code-color-red">' + escape(piece[left:right], quote=False) + '</span>')
                    cursor = right
                parts.append(escape(piece[cursor:], quote=False))
                self.replacements.append((start, end, "".join(parts)))
            position += len(piece)


class CodeColorPostprocessor(Postprocessor):
    def run(self, text):
        if "data-red-text" not in text:
            return text
        try:
            parser = CodeColorParser(text)
            parser.feed(text)
            parser.close()
        except ValueError as exc:
            source = "Markdown"
            if "relpath" in self.md.treeprocessors:
                source = self.md.treeprocessors["relpath"].file.src_uri
            raise PluginError(f"{source}: 代码标色配置错误: {exc}") from exc
        for start, end, replacement in reversed(parser.replacements):
            text = text[:start] + replacement + text[end:]
        return text


class CodeColorExtension(Extension):
    def extendMarkdown(self, md):
        # PyMdown 10.21 emits custom data attributes verbatim. Escape the rule
        # before its normal formatter writes HTML, including quotes and '&'.
        fence = md.preprocessors["fenced_code_block"].extension.superfences[0]
        validator = fence["validator"]

        def validate(language, inputs, options, attrs, markdown):
            accepted = validator(language, inputs, options, attrs, markdown)
            if "data-red-text" in attrs:
                attrs["data-red-text"] = escape(attrs["data-red-text"], quote=True)
            return accepted

        fence["validator"] = validate
        # Run after fenced HTML and escaped characters have been restored.
        # A Markdown extension also covers Material's later blog excerpt render.
        md.postprocessors.register(CodeColorPostprocessor(md), "code_colors", -5)


def on_config(config):
    config.markdown_extensions[:] = [
        extension for extension in config.markdown_extensions
        if not isinstance(extension, CodeColorExtension)
    ]
    config.markdown_extensions.append(CodeColorExtension())
    return config
