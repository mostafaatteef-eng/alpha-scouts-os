// Minimal declarations for the edge-function sources, so `tsc -p tsconfig.functions.json` can check
// them. The functions run on Deno; the application's own tsconfig never saw them, which is how a missing
// import survived into a snapshot. These are deliberately narrow: enough to type-check, nothing invented.

declare namespace Deno {
  function serve(handler: (request: Request) => Response | Promise<Response>): void;
  const env: {
    get(key: string): string | undefined;
  };
}

// Remote modules: the functions import the Supabase client from esm.sh. Type-checking their internals is
// not the point; catching a wrong or missing local import is.
declare module 'https://*';

declare module 'https://esm.sh/@supabase/supabase-js@2' {
  export function createClient(url: string, key: string, options?: Record<string, unknown>): any;
}
