import Image from "next/image";

export function AlignmentArtwork({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`alignment-art${compact ? " alignment-art-compact" : ""}`}>
      <Image src="/alignment-art.png" alt="" width={845} height={700} priority={!compact} className="alignment-art-image" />
    </div>
  );
}
