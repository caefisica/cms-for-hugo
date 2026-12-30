package main

import (
	"bytes"
	"errors"
	"fmt"
	"html/template"
	"path"
	"slices"
	"strings"
)

type limitedBuffer struct{ data bytes.Buffer }

func (b *limitedBuffer) String() string { return b.data.String() }

func (b *limitedBuffer) Write(p []byte) (int, error) {
	if b.data.Len()+len(p) > 2<<20 {
		return 0, errors.New("template output exceeds 2 MiB")
	}
	return b.data.Write(p)
}

func where(pages []*page, key, value string) ([]*page, error) {
	if key != "Section" {
		return nil, errors.New("only Section filters are supported")
	}
	var result []*page
	for _, p := range pages {
		if p.Section == value {
			result = append(result, p)
		}
	}
	return result, nil
}

func dict(pairs ...any) (map[string]any, error) {
	if len(pairs)%2 != 0 {
		return nil, errors.New("dict needs key and value pairs")
	}
	result := map[string]any{}
	for i := 0; i < len(pairs); i += 2 {
		key, ok := pairs[i].(string)
		if !ok {
			return nil, errors.New("expected a string key")
		}
		result[key] = pairs[i+1]
	}
	return result, nil
}

func (in *input) execute(name string, data any) (string, error) {
	return in.executeAt(name, data, 0)
}

func (in *input) partial(name string, data any, depth int) (template.HTML, error) {
	for _, prefix := range []string{"_partials/", "partials/"} {
		if _, ok := in.Layouts[prefix+name]; ok {
			html, err := in.executeAt(prefix+name, data, depth+1)
			return template.HTML(html), err
		}
	}
	return "", fmt.Errorf("missing partial %s", name)
}

func unique[T comparable](values []T) []T {
	seen := make(map[T]bool)
	var result []T
	for _, value := range values {
		if !seen[value] {
			result = append(result, value)
			seen[value] = true
		}
	}
	return result
}

func (in *input) functions(depth int) template.FuncMap {
	return template.FuncMap{
		"slice": func(values ...string) []string { return values },
		"in":    slices.Contains[[]string, string],
		"append": func(value string, items []string) []string {
			return append(slices.Clip(items), value)
		},
		"uniq": func(values any) (any, error) {
			switch items := values.(type) {
			case []string:
				return unique(items), nil
			case []template.HTML:
				return unique(items), nil
			default:
				return nil, errors.New("uniq requires a string or HTML slice")
			}
		},
		"delimit": strings.Join,
		"apply": func(items []string, function, name, argument string) ([]template.HTML, error) {
			if function != "partial" || argument != "." {
				return nil, errors.New("apply requires a partial with the current item")
			}
			var result []template.HTML
			total := 0
			for _, item := range items {
				html, err := in.partial(name, item, depth)
				if err != nil {
					return nil, err
				}
				total += len(html)
				if total > 2<<20 {
					return nil, errors.New("partial collection exceeds 2 MiB")
				}
				result = append(result, html)
			}
			return result, nil
		},
		"dict": dict,
		"errorf": func(format string, args ...any) (string, error) {
			return "", fmt.Errorf(format, args...)
		},
		"partial": func(name string, data any) (template.HTML, error) {
			return in.partial(name, data, depth)
		},
		"site": func() *site { return in.Draft.Site },
		"default": func(fallback, value any) any {
			if value == nil || value == "" {
				return fallback
			}
			return value
		},
		"relURL":   func(value string) string { return "/" + strings.TrimPrefix(value, "/") },
		"where":    where,
		"safeHTML": func(value string) template.HTML { return template.HTML(value) },
	}
}

func (in *input) executeAt(name string, data any, depth int) (string, error) {
	if depth > 16 {
		return "", errors.New("partial nesting exceeds 16 levels")
	}
	source, ok := in.Layouts[name]
	if !ok {
		return "", fmt.Errorf("missing layout %s", name)
	}
	tmpl, err := template.New(name).Funcs(in.functions(depth)).Option("missingkey=error").Parse(source)
	if err != nil {
		return "", err
	}

	if depth == 0 && tmpl.Lookup("main") != nil {
		for _, file := range []string{path.Join(path.Dir(name), "baseof.html"), "baseof.html", "_default/baseof.html"} {
			if base, ok := in.Layouts[file]; ok {
				tmpl, err = template.New(file).Funcs(in.functions(depth)).Option("missingkey=error").Parse(base)
				if err != nil {
					return "", err
				}
				_, err = tmpl.New(name).Parse(source)
				break
			}
		}
	}
	if err != nil {
		return "", err
	}

	var result limitedBuffer
	if err := tmpl.Execute(&result, data); err != nil {
		return "", err
	}
	return result.String(), nil
}

func (in *input) layout() (string, error) {
	p := in.Draft
	var candidates []string
	if p.Kind == "home" {
		candidates = append(candidates, "home.html", "index.html")
	}
	names := []string{"page", "single"}
	if p.Kind != "page" {
		names = []string{"section", "list"}
	}
	if layout, ok := p.Params["layout"].(string); ok {
		names = append([]string{layout}, names...)
	}
	section := p.Section
	if value, ok := p.Params["type"].(string); ok {
		section = value
	}

	for _, folder := range []string{section, "", "_default"} {
		for _, name := range names {
			candidates = append(candidates, path.Join(folder, name+".html"))
		}
	}
	for _, name := range candidates {
		if _, ok := in.Layouts[name]; ok {
			return name, nil
		}
	}
	return "", fmt.Errorf("no %s layout for %s", p.Kind, p.Path)
}
