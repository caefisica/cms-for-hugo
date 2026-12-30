package main

import (
	"encoding/json"
	"errors"
	"html/template"
	"log"
	"os"
	"strings"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
)

type result struct {
	HTML   string `json:"html"`
	Themed bool   `json:"themed"`
	Reason string `json:"reason,omitempty"`
}

func (in *input) content(expand bool) (string, error) {
	source := []byte(in.Body)
	markdown := goldmark.New(
		goldmark.WithExtensions(extension.Table, extension.Strikethrough, extension.TaskList, extension.Linkify, extension.Footnote, extension.Typographer),
		goldmark.WithParserOptions(parser.WithAutoHeadingID()),
	)
	doc := markdown.Parser().Parse(text.NewReader(source))
	var out limitedBuffer
	for node := doc.FirstChild(); node != nil; node = node.NextSibling() {
		if expand && node.Kind() == ast.KindParagraph {
			line := strings.TrimSpace(string(node.Lines().Value(source)))
			if strings.Contains(line, "{{<") || strings.Contains(line, "{{%") {
				html, last, err := in.shortcode(line, node, source)
				if err != nil {
					return "", err
				}
				node = last
				if _, err := out.Write([]byte(html)); err != nil {
					return "", err
				}
				continue
			}
		}
		if err := markdown.Renderer().Render(&out, source, node); err != nil {
			return "", err
		}
	}
	return out.String(), nil
}

func (in *input) themed() (string, error) {
	if len(in.Layouts) == 0 {
		return "", errors.New("The deployed branch has no Hugo layouts")
	}
	name, err := in.layout()
	if err != nil {
		return "", err
	}
	body, err := in.content(true)
	if err != nil {
		return "", err
	}
	in.Draft.Content = template.HTML(body)
	html, err := in.execute(name, in.Draft)
	if err == nil && strings.TrimSpace(html) == "" {
		return "", errors.New("empty layout")
	}
	return html, err
}

func (in *input) preview() (result, error) {
	in.buildSite()
	html, err := in.themed()
	if err == nil {
		return result{HTML: html, Themed: true}, nil
	}

	body, fallbackErr := in.content(false)
	title := template.HTMLEscapeString(in.Draft.Title)
	return result{HTML: "<h1>" + title + "</h1>" + body, Reason: err.Error()}, fallbackErr
}

func main() {
	var in input
	if err := json.NewDecoder(os.Stdin).Decode(&in); err != nil {
		log.Fatal(err)
	}
	rendered, err := in.preview()
	if err != nil {
		log.Fatal(err)
	}
	if err := json.NewEncoder(os.Stdout).Encode(rendered); err != nil {
		log.Fatal(err)
	}
}
