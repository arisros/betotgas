FROM node:22-bookworm-slim AS client
WORKDIR /src/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client ./
COPY docs/protocol-fixtures.json docs/voice-fixtures.json /src/docs/
ARG VITE_RELEASE_NUMBER VITE_RELEASE_COMMIT VITE_RELEASE_MERGED_AT
RUN npm run build

FROM rust:1.95-slim-bookworm AS server
WORKDIR /src/server
COPY server ./
RUN cargo build --release --locked

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=server /src/server/target/release/betotgas-server /betotgas-server
COPY --from=client /src/client/dist /client
ENV BETOTGAS_ADDRESS=0.0.0.0:8080 BETOTGAS_CLIENT_DIR=/client
EXPOSE 8080
ENTRYPOINT ["/betotgas-server"]
