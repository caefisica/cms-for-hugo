package main

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSnapshot(t *testing.T) {
	dir := t.TempDir()
	request := func(operation string, input *bytes.Buffer) string {
		t.Helper()
		var result bytes.Buffer
		if err := run(context.Background(), dir, operation, input, &result); err != nil {
			t.Fatal(err)
		}
		return result.String()
	}

	source := "---\ntitle: Original\n---\n"
	const path = "content/posts/one/index.md"
	for name, text := range map[string]string{
		"hugo.toml":                    "title = 'Fixture'",
		path:                           source,
		"layouts/_default/single.html": "Theme: {{ .Title }} {{ .Content }} {{ with .Resources.GetMatch \"note.txt\" }}{{ .Content }}{{ end }}",
		"layouts/shortcodes/test.html": "shortcode",
	} {
		file := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}

	checkSource := func() {
		t.Helper()
		result := request("discover", &bytes.Buffer{})
		var found inventory
		if err := json.Unmarshal([]byte(result), &found); err != nil {
			t.Fatal(err)
		}
		pages := found.Pages
		if len(pages) != 1 || pages[0].Source != source || pages[0].Section != "posts" {
			t.Fatal(result)
		}
	}
	checkSource()

	draftJSON, err := json.Marshal(draft{
		Path:   path,
		Source: "---\ntitle: Draft\ndraft: true\n---\n{{< test >}}",
		Files:  map[string][]byte{"note.txt": []byte("attachment")},
	})
	if err != nil {
		t.Fatal(err)
	}
	html := request("preview", bytes.NewBuffer(draftJSON))
	for _, part := range []string{"Theme: Draft", "shortcode", "attachment"} {
		if !strings.Contains(html, part) {
			t.Fatalf("missing %s in %s", part, html)
		}
	}
	checkSource()
}
