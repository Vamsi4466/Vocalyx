alter table "public"."DocumentChunks"
add column tsv tsvector
generated always as (to_tsvector('english', content)) stored;

create index "documentchunks_tsv_idx"
on "public"."DocumentChunks"
using gin (tsv);