package main

import (
	"io"
	"log"
	"os"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
)

func render(input io.Reader, output io.Writer) error {
	source, err := io.ReadAll(input)
	if err != nil {
		return err
	}

	markdown := goldmark.New(
		goldmark.WithExtensions(extension.Table, extension.Strikethrough, extension.TaskList, extension.Linkify, extension.Footnote, extension.Typographer),
		goldmark.WithParserOptions(parser.WithAutoHeadingID()),
	)
	return markdown.Convert(source, output)
}

func main() {
	if err := render(os.Stdin, os.Stdout); err != nil {
		log.Fatal(err)
	}
}
