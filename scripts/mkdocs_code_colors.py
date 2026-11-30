"""Color code lines and fragments while preserving SuperFences and copy text."""

from html import escape, unescape
from html.parser import HTMLParser
import json
import re

from markdown.extensions import Extension
from markdown.postprocessors import Postprocessor
from mkdocs.exceptions import PluginError


COLORS = ("red", "green", "sky", "purple")
COLOR_ATTRIBUTE = re.compile(r"data-(" + "|".join(COLORS) + r")-(lines|text)$")


def parse_rules(attrs):
    line_ranges = []
    text_rules = {}
    for attribute, value in attrs.items():
        match = COLOR_ATTRIBUTE.fullmatch(attribute)
        if not match:
            continue
        color, kind = match.groups()
        value = value or ""
        if kind == "lines":
            if not value.strip():
                raise ValueError(f'{attribute} 应为 "行号 行号-行号"')
            for entry in value.split():
                if not re.fullmatch(r"[1-9][0-9]*(?:-[1-9][0-9]*)?", entry):
                    raise ValueError(f"{attribute} 包含无效行号 {entry!r}")
                bounds = entry.split("-")
                first, last = int(bounds[0]), int(bounds[-1])
                if first > last:
                    raise ValueError(f"{attribute} 行号范围倒置: {entry}")
                line_ranges.append((first, last, color, attribute))
            continue

        rules = json.loads(value) if value.lstrip().startswith("[") else [value]
        if not isinstance(rules, list) or not rules:
            raise ValueError(f'{attribute} 应为 "行号:目标文字" 或此类字符串的 JSON 列表')
        for rule in rules:
            if not isinstance(rule, str):
                raise ValueError(f"{attribute} 的每条规则必须是字符串")
            line, separator, text = rule.partition(":")
            if not line.isdecimal() or int(line) < 1 or not separator or not text:
                raise ValueError(f'{attribute}={rule!r} 应为 "正整数行号:目标文字"')
            text_rules.setdefault(int(line), []).append((text, color, attribute))
    return line_ranges, text_rules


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
        self.line_ranges = []
        self.text_rules = {}
        self.line_tags = []
        self.pieces = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if not self.div_depth:
            if tag != "div" or "highlight" not in attrs.get("class", "").split():
                return
            self.line_ranges, self.text_rules = parse_rules(attrs)
            if not self.line_ranges and not self.text_rules:
                return
            self.div_depth = 1
            self.line_count = 0
            self.line_tags = []
            self.pieces = {}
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
                start = self.source_offset()
                self.line_tags.append((start, start + len(self.get_starttag_text()), attrs))
            if "linenos" in attrs.get("class", "").split():
                self.skip_depth = self.span_depth

    def handle_endtag(self, tag):
        if not self.div_depth:
            return
        if tag == "div":
            self.div_depth -= 1
            if not self.div_depth:
                self.apply_colors()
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
        if self.in_code and self.current_line in self.text_rules and not self.skip_depth:
            start = self.source_offset()
            self.pieces.setdefault(self.current_line, []).append((start, start + raw_length, text))

    def apply_colors(self):
        if not self.line_count:
            raise ValueError('代码标色需要 pymdownx.highlight 的 line_spans: __span')
        line_colors = {}
        for first, last, color, attribute in self.line_ranges:
            if last > self.line_count:
                raise ValueError(f"{attribute} 行号 {last} 超出代码块的 {self.line_count} 行")
            for line in range(first, last + 1):
                if line in line_colors and line_colors[line] != color:
                    raise ValueError(f"第 {line} 行被指定了多个整行颜色")
                line_colors[line] = color
        for line, color in line_colors.items():
            start, end, attrs = self.line_tags[line - 1]
            attrs = dict(attrs)
            attrs["class"] = " ".join(filter(None, [
                attrs.get("class"), "code-line-color", f"code-color-{color}",
            ]))
            tag = "<span" + "".join(f' {key}="{escape(value, quote=True)}"' for key, value in attrs.items()) + ">"
            self.replacements.append((start, end, tag))

        for line, rules in self.text_rules.items():
            if line > self.line_count:
                raise ValueError(f"{rules[0][2]} 行号 {line} 超出代码块的 {self.line_count} 行")
            pieces = self.pieces.get(line, [])
            text = "".join(piece[2] for piece in pieces)
            matches = []
            for needle, color, attribute in rules:
                found = list(re.finditer(re.escape(needle), text))
                if not found:
                    raise ValueError(f"{attribute} 在第 {line} 行未找到 {needle!r}")
                matches.extend((match.start(), match.end(), color) for match in found)
            matches.sort()
            for previous, current in zip(matches, matches[1:]):
                if previous[1] > current[0]:
                    raise ValueError(f"第 {line} 行的局部标色规则互相重叠")
            self.color_pieces(pieces, matches)

    def color_pieces(self, pieces, matches):
        # Match decoded text across syntax tokens and entities, then edit only
        # the affected text nodes. Original tags and every code character survive.
        position = 0
        for start, end, piece in pieces:
            overlaps = [(max(left - position, 0), min(right - position, len(piece)), color)
                        for left, right, color in matches
                        if left < position + len(piece) and right > position]
            if overlaps:
                parts = []
                cursor = 0
                for left, right, color in overlaps:
                    parts.append(escape(piece[cursor:left], quote=False))
                    parts.append(f'<span class="code-color-{color}">' + escape(piece[left:right], quote=False) + '</span>')
                    cursor = right
                parts.append(escape(piece[cursor:], quote=False))
                self.replacements.append((start, end, "".join(parts)))
            position += len(piece)


class CodeColorPostprocessor(Postprocessor):
    def run(self, text):
        if not any(f"data-{color}-" in text for color in COLORS):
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
        for start, end, replacement in sorted(parser.replacements, reverse=True):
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
            for attribute in attrs:
                if COLOR_ATTRIBUTE.fullmatch(attribute):
                    attrs[attribute] = escape(attrs[attribute], quote=True)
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
