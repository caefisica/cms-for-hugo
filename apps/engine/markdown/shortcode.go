package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"text/scanner"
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

func (in *input) shortcode(line string) (string, error) {
	if !strings.HasPrefix(line, "{{<") || !strings.HasSuffix(line, ">}}") {
		return "", errors.New("expected a standalone shortcode")
	}
	var lexer scanner.Scanner
	body := strings.TrimSpace(line[3 : len(line)-3])
	lexer.Init(strings.NewReader(strings.TrimSuffix(body, "/")))
	lexer.Mode = scanner.ScanIdents | scanner.ScanStrings | scanner.ScanInts
	lexer.Error = func(*scanner.Scanner, string) {}
	if lexer.Scan() != scanner.Ident {
		return "", errors.New("invalid shortcode name")
	}
	sc := shortcode{Page: in.Draft, Name: lexer.TokenText()}
	if err := sc.parseParams(&lexer); err != nil {
		return "", err
	}

	for _, prefix := range []string{"_shortcodes/", "shortcodes/"} {
		name := prefix + sc.Name + ".html"
		if source, ok := in.Layouts[name]; ok {
			needsInner := strings.Contains(source, ".Inner")
			if needsInner != strings.HasSuffix(body, "/") {
				return "", fmt.Errorf("expected matching closing syntax for shortcode %s", sc.Name)
			}
			return in.execute(name, sc)
		}
	}
	return "", fmt.Errorf("unknown shortcode %s", sc.Name)
}
