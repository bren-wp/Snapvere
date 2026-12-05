// Snapvere by Brendigo
import { Folder, Image } from "lucide-react";

/** Decorative layered tiles inspired by the immutable collection references. */
export default function CollectionEmptyArt({folder = false}: {folder?: boolean}) {
  const Symbol = folder ? Folder : Image;
  return <div className="snapvere-collection-art" aria-hidden="true">
    <span className="snapvere-collection-art-back" />
    <span className="snapvere-collection-art-front"><Symbol strokeWidth={1.7} /></span>
  </div>;
}
