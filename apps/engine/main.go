package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"regexp"
	"sync"
	"time"
)

func run(ctx context.Context, src, operation string, input io.Reader, output io.Writer) error {
	dir, err := os.MkdirTemp("", "hugo-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)

	if err := copySite(dir, src); err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	switch operation {
	case "discover":
		pages, err := discover(ctx, dir)
		if err != nil {
			return err
		}
		return json.NewEncoder(output).Encode(pages)
	case "preview":
		var d draft
		if err := json.NewDecoder(input).Decode(&d); err != nil {
			return err
		}
		html, err := preview(ctx, dir, d)
		if err != nil {
			return err
		}
		return json.NewEncoder(output).Encode(html)
	}
	return errors.New("unknown operation")
}

type engine struct {
	mu     sync.Mutex
	commit string
	site   string
}

var sha = regexp.MustCompile("^[a-f0-9]{40}$")

func (e *engine) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	e.mu.Lock()
	defer e.mu.Unlock()
	commit := r.Header.Get("X-Commit")
	if !sha.MatchString(commit) {
		http.Error(w, "invalid commit", 400)
		return
	}

	if r.Method == "PUT" && r.URL.Path == "/site" {
		e.install(w, r.Body, commit)
		return
	}

	if r.Method != "POST" || (r.URL.Path != "/preview" && r.URL.Path != "/discover") {
		http.NotFound(w, r)
		return
	}
	if e.commit != commit {
		http.Error(w, "snapshot required", 412)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if err := run(r.Context(), e.site, r.URL.Path[1:], http.MaxBytesReader(w, r.Body, 64<<20), w); err != nil {
		http.Error(w, err.Error(), 422)
	}
}

func (e *engine) install(w http.ResponseWriter, body io.Reader, commit string) {
	dir, err := os.MkdirTemp("", "snapshot-")
	if err != nil {
		http.Error(w, "storage unavailable", 500)
		return
	}

	if err := extract(dir, body); err != nil {
		os.RemoveAll(dir)
		http.Error(w, "invalid site archive", 422)
		return
	}

	if e.site != "" {
		os.RemoveAll(e.site)
	}
	e.site, e.commit = dir, commit
	w.WriteHeader(204)
}

func main() {
	if len(os.Args) == 3 {
		if err := run(context.Background(), os.Args[1], os.Args[2], os.Stdin, os.Stdout); err != nil {
			log.Fatal(err)
		}
		return
	}

	server := http.Server{
		Addr:              ":8080",
		Handler:           &engine{},
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      120 * time.Second,
	}
	log.Fatal(server.ListenAndServe())
}
