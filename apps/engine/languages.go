package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

// language says where Hugo reads the pages of one language. A site keeps each
// language in its own folder, or marks translations with a filename suffix.
type language struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Folder string `json:"folder"`
	Suffix string `json:"suffix"`
}

type mount struct {
	Source string `json:"source"`
	Target string `json:"target"`
	Sites  struct {
		Matrix struct {
			Languages []string `json:"languages"`
		} `json:"matrix"`
	} `json:"sites"`
}

type siteConfig struct {
	Default   string   `json:"defaultcontentlanguage"`
	Disabled  []string `json:"disablelanguages"`
	Languages map[string]struct {
		Label string `json:"label"`
	} `json:"languages"`
	Module struct {
		Mounts []mount `json:"mounts"`
	} `json:"module"`
}

// codes lists the enabled languages, the default one first. Hugo leaves out a
// language whose settings are all empty.
func (config siteConfig) codes() []string {
	codes := []string{config.Default}
	for code := range config.Languages {
		if code != config.Default && !slices.Contains(config.Disabled, code) {
			codes = append(codes, code)
		}
	}
	return codes
}

func (config siteConfig) contentLanguages() []language {
	languages := []language{}
	add := func(code, folder, suffix string) {
		name := cmp.Or(config.Languages[code].Label, code)
		languages = append(languages, language{Code: code, Name: name, Folder: folder, Suffix: suffix})
	}

	enabled := config.codes()
	for _, mount := range config.Module.Mounts {
		inContent := mount.Source == "content" || strings.HasPrefix(mount.Source, "content/")
		if mount.Target != "content" || !inContent {
			continue
		}

		if own := mount.Sites.Matrix.Languages; len(own) > 0 {
			for _, code := range own {
				add(code, mount.Source, "")
			}
			continue
		}
		for _, code := range enabled {
			suffix := ""
			if code != config.Default {
				suffix = "." + code
			}
			add(code, mount.Source, suffix)
		}
	}

	slices.SortFunc(languages, func(a, b language) int {
		if (a.Code == config.Default) != (b.Code == config.Default) {
			if a.Code == config.Default {
				return -1
			}
			return 1
		}
		return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.Folder, b.Folder))
	})
	return languages
}

func contentLanguages(ctx context.Context, dir string) ([]language, error) {
	out, err := hugo(ctx, dir, "config", "--format", "json")
	if err != nil {
		return nil, err
	}

	var config siteConfig
	if err := json.Unmarshal(out, &config); err != nil {
		return nil, err
	}
	languages := config.contentLanguages()
	if len(languages) == 0 {
		return nil, errors.New("Hugo does not read this site's pages from content/. The CMS supports only that folder")
	}
	return languages, nil
}
