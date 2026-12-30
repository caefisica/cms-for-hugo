package main

import (
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

type draft struct {
	Path   string            `json:"path"`
	Source string            `json:"source"`
	Files  map[string][]byte `json:"files"`
}

type page struct {
	Path      string `json:"path"`
	Source    string `json:"source"`
	Permalink string `json:"permalink"`
	Kind      string `json:"kind"`
	Section   string `json:"section"`
}

func hugo(ctx context.Context, dir string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, "hugo", append(args, "--source", dir)...)
	cmd.Env = []string{
		"HOME=" + os.Getenv("HOME"),
		"PATH=" + os.Getenv("PATH"),
		"HUGO_CACHEDIR=" + filepath.Join(dir, ".cache"),
		"HUGO_BASEURL=https://preview.invalid/",
		"GOPROXY=off",
		"HUGO_ENABLEGITINFO=false",
	}
	out, err := cmd.Output()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return nil, fmt.Errorf("Hugo: %.1500s", exit.Stderr)
		}
		return nil, err
	}
	return out, nil
}

func catalog(ctx context.Context, dir string) ([]page, error) {
	out, err := hugo(ctx, dir, "list", "all")
	if err != nil {
		return nil, err
	}

	rows := csv.NewReader(strings.NewReader(string(out)))
	header, err := rows.Read()
	if err != nil {
		return nil, err
	}

	columns := map[string]int{}
	for i, name := range header {
		columns[name] = i
	}
	for _, key := range []string{"path", "permalink", "kind", "section"} {
		if _, ok := columns[key]; !ok {
			return nil, fmt.Errorf("missing Hugo column %s", key)
		}
	}

	pages := []page{}
	for {
		row, err := rows.Read()
		if err == io.EOF {
			return pages, nil
		}
		if err != nil {
			return nil, err
		}
		path := row[columns["path"]]
		if !isPage(path) {
			continue
		}
		pages = append(pages, page{
			Path:      path,
			Permalink: row[columns["permalink"]],
			Kind:      row[columns["kind"]],
			Section:   row[columns["section"]],
		})
	}
}

func isPage(path string) bool {
	extension := filepath.Ext(path)
	return strings.HasPrefix(path, "content/") && (extension == ".md" || extension == ".markdown")
}

func discover(ctx context.Context, dir string) (inventory, error) {
	languages, err := contentLanguages(ctx, dir)
	if err != nil {
		return inventory{}, err
	}
	pages, err := catalog(ctx, dir)
	if err != nil {
		return inventory{}, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return inventory{}, err
	}

	defer root.Close()

	for i, p := range pages {
		data, err := root.ReadFile(p.Path)
		if err != nil {
			return inventory{}, err
		}
		pages[i].Source = string(data)
	}
	return inventory{Languages: languages, Pages: pages}, nil
}

func overlay(root *os.Root, d draft) error {
	if !isPage(d.Path) || filepath.Clean(d.Path) != d.Path {
		return errors.New("invalid draft path")
	}

	dir := filepath.Dir(d.Path)
	if err := root.MkdirAll(dir, 0700); err != nil {
		return err
	}

	for name, data := range d.Files {
		if filepath.Base(name) != name || strings.HasPrefix(name, ".") || name == filepath.Base(d.Path) {
			return errors.New("invalid attachment")
		}
		if err := root.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			return err
		}
	}
	return root.WriteFile(d.Path, []byte(d.Source), 0600)
}

func preview(ctx context.Context, dir string, d draft) (string, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return "", err
	}

	defer root.Close()
	if err := overlay(root, d); err != nil {
		return "", err
	}
	pages, err := catalog(ctx, dir)
	if err != nil {
		return "", err
	}

	for _, p := range pages {
		if p.Path != d.Path {
			continue
		}
		u, err := url.Parse(p.Permalink)
		if err != nil || u.Host != "preview.invalid" {
			return "", errors.New("unsupported Hugo permalink")
		}
		path := strings.TrimPrefix(u.Path, "/")
		if strings.HasSuffix(u.Path, "/") {
			path += "index.html"
		}
		if !filepath.IsLocal(path) || !strings.HasSuffix(path, ".html") {
			return "", errors.New("expected HTML permalink")
		}
		if _, err := hugo(ctx, dir, "--buildDrafts", "--buildFuture", "--buildExpired", "--destination", filepath.Join(dir, "public")); err != nil {
			return "", err
		}
		html, err := root.ReadFile(filepath.Join("public", path))
		return string(html), err
	}
	return "", errors.New("Hugo did not resolve the draft")
}
