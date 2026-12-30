package main

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestContentLanguages(t *testing.T) {
	const languages = "defaultContentLanguage = 'en'\n[languages.en]\nlabel = 'English'\n[languages.fr]\nweight = 2\n[languages.de]\ndisabled = true\n"
	byFolder := strings.NewReplacer(
		"[languages.en]", "[languages.en]\ncontentDir = 'content/en'",
		"[languages.fr]\nweight = 2", "[languages.fr]\ncontentDir = 'content/fr'",
	).Replace(languages)

	for name, site := range map[string]struct {
		config string
		want   []language
	}{
		"suffixes": {languages, []language{{"en", "English", "content", ""}, {"fr", "fr", "content", ".fr"}}},
		"folders":  {byFolder, []language{{"en", "English", "content/en", ""}, {"fr", "fr", "content/fr", ""}}},
	} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			if err := os.WriteFile(filepath.Join(dir, "hugo.toml"), []byte(site.config), 0600); err != nil {
				t.Fatal(err)
			}

			got, err := contentLanguages(context.Background(), dir)
			if err != nil || !slices.Equal(got, site.want) {
				t.Fatal(got, err)
			}
		})
	}
}

func TestContentOutsideTheContentFolder(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "hugo.toml"), []byte("contentDir = 'pages'"), 0600); err != nil {
		t.Fatal(err)
	}
	if got, err := contentLanguages(context.Background(), dir); err == nil {
		t.Fatal(got)
	}
}
