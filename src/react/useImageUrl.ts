import { useEffect, useState } from "react";

/** Object URL of an image, revoked when `image` changes (by identity) or on unmount. */
export const useImageUrl = (image: { bytes: Uint8Array; type: string } | null | undefined): string | null => {
  const [made, setMade] = useState<{ image: unknown; url: string } | null>(null);
  useEffect(() => {
    if (!image?.bytes.length) return;
    const url = URL.createObjectURL(new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: image.type }));
    setMade({ image, url });
    return () => URL.revokeObjectURL(url);
  }, [image]);
  // URLs of earlier images are revoked.
  return image && made?.image === image ? made.url : null;
};
