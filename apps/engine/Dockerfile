FROM golang:1.27.5-bookworm AS builder
WORKDIR /src
COPY go.mod *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /engine .
ADD --checksum=sha256:6c945801f805c730c37dfc6ab98a06f98bd75f105bb5f9d8ce8ad4c1b7f15034 https://github.com/gohugoio/hugo/releases/download/v0.172.0/hugo_extended_0.172.0_linux-amd64.tar.gz /tmp/hugo.tar.gz
RUN tar -xzf /tmp/hugo.tar.gz -C /usr/local/bin hugo

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 && rm -rf /var/lib/apt/lists/*
COPY --from=builder /usr/local/bin/hugo /usr/local/bin/hugo
COPY --from=builder /engine /usr/local/bin/engine
ENV HOME=/tmp
USER 65534:65534
RUN hugo version
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/engine"]
