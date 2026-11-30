import { QRCodeSVG } from "qrcode.react";
export default function QrCode({ value }: { value: string }) {
  return (
    <QRCodeSVG
      value={value}
      size={250}
      level="M"
      marginSize={4}
      fgColor="#006f65"
      bgColor="#ffffff"
      aria-label="Mã QR check-in"
      role="img"
    />
  );
}
