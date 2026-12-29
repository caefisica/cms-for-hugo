package main

import (
	"context"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

type configuration struct {
	Title      string            `json:"title"`
	Params     map[string]any    `json:"params"`
	Taxonomies map[string]string `json:"taxonomies"`
	Theme      []string          `json:"theme"`
}

type snapshot struct {
	Config  configuration     `json:"config"`
	Layouts map[string]string `json:"layouts"`
	Pages   []page            `json:"pages"`
}

func readLayouts(root string, layouts map[string]string) error {
	if _, err := os.Stat(root); os.IsNotExist(err) {
		return nil
	}
	return filepath.WalkDir(root, func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.Type().IsRegular() || !strings.HasSuffix(name, ".html") {
			return nil
		}

		relative, err := filepath.Rel(root, name)
		if err != nil {
			return err
		}
		source, err := os.ReadFile(name)
		if err != nil {
			return err
		}
		layouts[filepath.ToSlash(relative)] = string(source)
		return nil
	})
}

func indexSite(ctx context.Context, dir string) (snapshot, error) {
	site := snapshot{Layouts: map[string]string{}}
	config, err := hugo(ctx, dir, "config", "--format", "json")
	if err != nil {
		return site, err
	}
	if err := json.Unmarshal(config, &site.Config); err != nil {
		return site, err
	}

	themes := site.Config.Theme
	for i := len(themes) - 1; i >= 0; i-- {
		if !filepath.IsLocal(themes[i]) {
			continue
		}
		if err := readLayouts(filepath.Join(dir, "themes", themes[i], "layouts"), site.Layouts); err != nil {
			return site, err
		}
	}
	if err := readLayouts(filepath.Join(dir, "layouts"), site.Layouts); err != nil {
		return site, err
	}

	site.Pages, err = discover(ctx, dir)
	return site, err
}
