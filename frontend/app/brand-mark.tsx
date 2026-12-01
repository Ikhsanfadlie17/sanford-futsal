import Image from "next/image";

export const brandName = "Sanford Futsal";
export const brandLogo = "/sanford-futsal.webp";

export function BrandMark({ alt = "" }: { alt?: string }) {
  return (
    <span className="brand-mark">
      <Image src={brandLogo} alt={alt} width={64} height={64} unoptimized />
    </span>
  );
}
