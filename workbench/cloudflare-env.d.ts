declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    SEO_IMPORT_SECRET?: string;
  }
}
