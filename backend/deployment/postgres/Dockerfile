FROM postgis/postgis:17-3.5-alpine

ARG PGVECTOR_COMMIT=8ee86c96f0fd72390f890aa8a336fda6d3ab4c6c

RUN apk add --no-cache --virtual .pgvector-build-deps build-base git \
    && git init /tmp/pgvector \
    && git -C /tmp/pgvector remote add origin https://github.com/pgvector/pgvector.git \
    && git -C /tmp/pgvector fetch --depth 1 origin "${PGVECTOR_COMMIT}" \
    && git -C /tmp/pgvector checkout --detach FETCH_HEAD \
    && make -C /tmp/pgvector OPTFLAGS="" with_llvm=no \
    && make -C /tmp/pgvector install with_llvm=no \
    && rm -rf /tmp/pgvector \
    && apk del .pgvector-build-deps
