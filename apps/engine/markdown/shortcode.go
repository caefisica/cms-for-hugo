package main

import (
	"errors"
	"fmt"
	"html/template"
	"strconv"
	"strings"
	"text/scanner"

	"github.com/yuin/goldmark/ast"
)

type shortcode struct {
	Page          *page
	Name          string
	Params        any
	IsNamedParams bool
	Inner         string
}

func (sc shortcode) Get(key any) any {
	switch params := sc.Params.(type) {
	case map[string]any:
		if name, ok := key.(string); ok {
			if value, found := params[name]; found {
				return value
			}
		}
	case []any:
		if index, ok := key.(int); ok && index >= 0 && index < len(params) {
			return params[index]
		}
	}
	return ""
}

func argument(token rune, value string) (any, error) {
	switch token {
	case scanner.String:
		return strconv.Unquote(value)
	case scanner.Int:
		return strconv.Atoi(value)
	case scanner.Ident:
		if value == "true" || value == "false" {
			return value == "true", nil
		}
		return value, nil
	}
	return nil, errors.New("invalid shortcode argument")
}

func (sc *shortcode) parseParams(lexer *scanner.Scanner) error {
	named := map[string]any{}
	var positional []any
	for token := lexer.Scan(); token != scanner.EOF; {
		key := lexer.TokenText()
		next := lexer.Scan()
		if token == scanner.Ident && next == '=' {
			valueType := lexer.Scan()
			value, err := argument(valueType, lexer.TokenText())
			if err != nil {
				return err
			}
			named[key] = value
			next = lexer.Scan()
		} else {
			value, err := argument(token, key)
			if err != nil {
				return err
			}
			positional = append(positional, value)
		}
		token = next
	}

	if lexer.ErrorCount != 0 {
		return errors.New("invalid shortcode syntax")
	}
	if len(named) > 0 && len(positional) > 0 {
		return errors.New("cannot mix named and positional shortcode arguments")
	}

	sc.IsNamedParams = len(named) > 0
	if sc.IsNamedParams {
		sc.Params = named
	} else {
		sc.Params = positional
	}
	return nil
}

func (p *page) RenderString(options map[string]any, source string) (template.HTML, error) {
	if len(options) != 1 || options["display"] != "block" {
		return "", errors.New("RenderString requires block display")
	}
	fragment := input{Body: source, Draft: p}
	html, err := fragment.content(false)
	return template.HTML(html), err
}

func (sc *shortcode) closingNode(open ast.Node, source []byte, layout string, selfClosing bool) (ast.Node, error) {
	if !strings.Contains(layout, ".Inner") {
		if selfClosing {
			return nil, fmt.Errorf("unexpected closing syntax for shortcode %s", sc.Name)
		}
		return open, nil
	}
	if selfClosing {
		return open, nil
	}

	start := open.Lines().At(0).Stop
	for node := open.NextSibling(); node != nil; node = node.NextSibling() {
		if node.Kind() != ast.KindParagraph {
			continue
		}
		line := strings.TrimSpace(string(node.Lines().Value(source)))
		if !strings.Contains(line, "{{<") && !strings.Contains(line, "{{%") {
			continue
		}
		tag := strings.TrimSuffix(strings.TrimPrefix(line, "{{<"), ">}}")
		if !strings.HasPrefix(line, "{{<") || !strings.HasSuffix(line, ">}}") || strings.TrimSpace(tag) != "/"+sc.Name {
			return nil, fmt.Errorf("unsupported nesting or closing syntax for shortcode %s", sc.Name)
		}
		sc.Inner = string(source[start:node.Lines().At(0).Start])
		return node, nil
	}
	return nil, fmt.Errorf("expected matching closing syntax for shortcode %s", sc.Name)
}

func (in *input) shortcode(line string, open ast.Node, source []byte) (string, ast.Node, error) {
	if !strings.HasPrefix(line, "{{<") || !strings.HasSuffix(line, ">}}") {
		return "", nil, errors.New("expected a standalone shortcode")
	}
	var lexer scanner.Scanner
	body := strings.TrimSpace(line[3 : len(line)-3])
	lexer.Init(strings.NewReader(strings.TrimSuffix(body, "/")))
	lexer.Mode = scanner.ScanIdents | scanner.ScanStrings | scanner.ScanInts
	lexer.Error = func(*scanner.Scanner, string) {}
	if lexer.Scan() != scanner.Ident {
		return "", nil, errors.New("invalid shortcode name")
	}
	sc := shortcode{Page: in.Draft, Name: lexer.TokenText()}
	if err := sc.parseParams(&lexer); err != nil {
		return "", nil, err
	}

	for _, prefix := range []string{"_shortcodes/", "shortcodes/"} {
		name := prefix + sc.Name + ".html"
		if layout, ok := in.Layouts[name]; ok {
			last, err := sc.closingNode(open, source, layout, strings.HasSuffix(body, "/"))
			if err != nil {
				return "", nil, err
			}
			html, err := in.execute(name, sc)
			return html, last, err
		}
	}
	return "", nil, fmt.Errorf("unknown shortcode %s", sc.Name)
}
