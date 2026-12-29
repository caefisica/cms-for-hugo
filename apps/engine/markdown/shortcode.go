package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"text/scanner"
)

type shortcode struct {
	Page   *page
	Name   string
	Params map[string]string
}

func (sc shortcode) Get(key string) string { return sc.Params[key] }

func (in *input) shortcode(line string) (string, error) {
	if !strings.HasPrefix(line, "{{<") || !strings.HasSuffix(line, ">}}") {
		return "", errors.New("expected a standalone shortcode")
	}
	var lexer scanner.Scanner
	lexer.Init(strings.NewReader(line[3 : len(line)-3]))
	lexer.Mode = scanner.ScanIdents | scanner.ScanStrings | scanner.ScanInts
	lexer.Error = func(*scanner.Scanner, string) {}
	if lexer.Scan() != scanner.Ident {
		return "", errors.New("invalid shortcode name")
	}
	sc := shortcode{Page: in.Draft, Name: lexer.TokenText(), Params: map[string]string{}}

	for token := lexer.Scan(); token != scanner.EOF; token = lexer.Scan() {
		key := lexer.TokenText()
		if token != scanner.Ident || lexer.Scan() != '=' {
			return "", errors.New("expected named shortcode arguments")
		}
		valueType := lexer.Scan()
		value := lexer.TokenText()
		switch valueType {
		case scanner.String:
			decoded, err := strconv.Unquote(value)
			if err != nil {
				return "", err
			}
			value = decoded
		case scanner.Int, scanner.Ident:
		default:
			return "", errors.New("invalid shortcode argument")
		}
		sc.Params[key] = value
	}
	if lexer.ErrorCount != 0 {
		return "", errors.New("invalid shortcode syntax")
	}

	for _, prefix := range []string{"_shortcodes/", "shortcodes/"} {
		name := prefix + sc.Name + ".html"
		if _, ok := in.Layouts[name]; ok {
			return in.execute(name, sc)
		}
	}
	return "", fmt.Errorf("unknown shortcode %s", sc.Name)
}
