/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Context shared by the docs route with components rendered inside MDX (e.g. <PageMeta />). */
    page?: {
      docId: string;
      projectId?: string;
      headings: { depth: number; slug: string; text: string }[];
    };
  }
}
