declare const markdown: {
  esc(value: unknown): string;
  inline(raw: unknown): string;
  render(source: unknown): string;
  blocks(source: unknown): ({ type: 'html'; html: string } | { type: 'code'; lang: string; code: string })[];
};
export = markdown;
