package main

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

func included(path string) bool {
	first, _, _ := strings.Cut(path, "/")
	switch first {
	case "assets", "content", "layouts", "themes", "data", "config", "i18n", "static", "_vendor", "archetypes", "go.mod", "go.sum":
		return true
	}
	switch filepath.Ext(first) {
	case ".toml", ".yaml", ".yml", ".json":
		base := strings.TrimSuffix(first, filepath.Ext(first))
		return base == "config" || base == "hugo"
	}
	return false
}

func copySite(dst, src string) error {
	return filepath.WalkDir(src, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		name, err := filepath.Rel(src, path)
		if err != nil || name == "." {
			return err
		}
		if !included(name) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.IsDir() {
			return os.Mkdir(filepath.Join(dst, name), 0700)
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		file, err := os.Open(path)
		if err != nil {
			return err
		}
		defer file.Close()
		return writeFile(filepath.Join(dst, name), file)
	})
}

func writeFile(path string, src io.Reader) error {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, err = io.Copy(file, src)
	return errors.Join(err, file.Close())
}
