package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"os"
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
	case "index":
		site, err := indexSite(ctx, dir)
		if err != nil {
			return err
		}
		return json.NewEncoder(output).Encode(site)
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

func main() {
	if len(os.Args) != 3 {
		log.Fatal("usage: engine SITE index|discover|preview")
	}
	if err := run(context.Background(), os.Args[1], os.Args[2], os.Stdin, os.Stdout); err != nil {
		log.Fatal(err)
	}
}
