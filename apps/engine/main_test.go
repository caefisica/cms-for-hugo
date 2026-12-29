package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func archive(t *testing.T, files map[string]string) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	gzipper := gzip.NewWriter(&buf)
	writer := tar.NewWriter(gzipper)

	for path, source := range files {
		if err := writer.WriteHeader(&tar.Header{Name: "site/" + path, Size: int64(len(source)), Mode: 0600}); err != nil {
			t.Fatal(err)
		}
		if _, err := writer.Write([]byte(source)); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err := gzipper.Close(); err != nil {
		t.Fatal(err)
	}
	return &buf
}

func TestSnapshot(t *testing.T) {
	e := &engine{}
	defer func() { os.RemoveAll(e.site) }()
	commit := strings.Repeat("a", 40)

	request := func(method, path string, body *bytes.Buffer, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, path, body)
		r.Header.Set("X-Commit", commit)
		response := httptest.NewRecorder()
		e.ServeHTTP(response, r)
		if response.Code != status {
			t.Fatalf("%s: %d %s", path, response.Code, response.Body.String())
		}
		return response.Body.String()
	}
	request("POST", "/discover", &bytes.Buffer{}, 412)
	source := "---\ntitle: Original\n---\n"
	const path = "content/posts/one/index.md"
	request("PUT", "/site", archive(t, map[string]string{
		"hugo.toml":                    "title = 'Fixture'",
		path:                           source,
		"layouts/_default/single.html": "Theme: {{ .Title }} {{ .Content }} {{ with .Resources.GetMatch \"note.txt\" }}{{ .Content }}{{ end }}",
		"layouts/shortcodes/test.html": "shortcode",
	}), 204)

	checkSource := func() {
		t.Helper()
		result := request("POST", "/discover", &bytes.Buffer{}, 200)
		var pages []page
		if err := json.Unmarshal([]byte(result), &pages); err != nil {
			t.Fatal(err)
		}
		if len(pages) != 1 || pages[0].Source != source || pages[0].Section != "posts" {
			t.Fatal(result)
		}
	}
	checkSource()

	draftJSON, err := json.Marshal(draft{Path: path, Source: "---\ntitle: Draft\ndraft: true\n---\n{{< test >}}", Files: map[string][]byte{"note.txt": []byte("attachment")}})
	if err != nil {
		t.Fatal(err)
	}
	html := request("POST", "/preview", bytes.NewBuffer(draftJSON), 200)
	for _, part := range []string{"Theme: Draft", "shortcode", "attachment"} {
		if !strings.Contains(html, part) {
			t.Fatalf("missing %s in %s", part, html)
		}
	}
	checkSource()

	commit = strings.Repeat("b", 40)
	request("POST", "/preview", bytes.NewBuffer(draftJSON), 412)
	request("PUT", "/site", archive(t, map[string]string{"content/../../escape": "invalid"}), 422)

	commit = strings.Repeat("a", 40)
	checkSource()
}
