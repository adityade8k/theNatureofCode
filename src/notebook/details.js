// Keep the fallback caption separate from the title the author actually saved.
export function readSketchDetails(title, description) {
  title=title.trim();
  description=description.trim();
  return {title, description, missing:!title?'title':!description?'description':null};
}
