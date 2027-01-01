/** Editorial pages render their reviewed, repository-owned HTML as one block. */
export function GuideContent({ content }: { content: string }) {
  return (
    <div className="public-guide-walkthrough">
      <div
        className="public-prose public-editorial-prose"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: build-time repository-owned content only.
        dangerouslySetInnerHTML={{ __html: content }}
      />
    </div>
  );
}
