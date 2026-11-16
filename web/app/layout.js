import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata = { title: "Monitoring Tong Sampah" };

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
