import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { BrandMark, brandLogo, brandName } from "./brand-mark";
import "./globals.css";
import "./motion.css";

const displayFont = localFont({
  src: "./fonts/barlow-condensed-800.woff2",
  weight: "800",
  display: "swap",
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: { default: brandName, template: "%s | " + brandName },
  description: "Lihat jadwal dan pesan lapangan Rumput Sintetis atau Matras.",
  icons: { icon: { url: brandLogo, type: "image/webp", sizes: "1024x1024" } },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id">
      <body id="atas" className={displayFont.variable}>
        <a className="skip-link" href="#konten">Lewati ke konten</a>
        <header className="topbar">
          <div className="shell site-nav">
            <Link className="brand" href="/">
              <BrandMark />
              {brandName}
            </Link>
            <nav aria-label="Navigasi utama">
              <Link className="nav-section" href="/#lapangan">Lapangan</Link>
              <Link className="nav-section" href="/#jadwal">Jadwal</Link>
              <Link className="nav-track" href="/cek">Cek booking</Link>
            </nav>
          </div>
        </header>
        {children}
        <footer className="site-footer">
          <div className="shell">
            <span className="footer-brand"><BrandMark /> {brandName}</span>
            <a href="#atas">Kembali ke atas <span aria-hidden="true">↑</span></a>
          </div>
        </footer>
      </body>
    </html>
  );
}
