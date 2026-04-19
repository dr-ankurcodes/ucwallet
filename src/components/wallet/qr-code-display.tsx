"use client";

import { useState, useEffect } from "react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { copyToClipboard } from "@/lib/utils";
import { Copy, Check } from "lucide-react";

interface QRCodeDisplayProps {
  address: string;
  label?: string;
}

export function QRCodeDisplay({ address, label }: QRCodeDisplayProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  useEffect(() => {
    QRCode.toDataURL(address, {
      width: 300,
      margin: 2,
      color: {
        dark: "#000000",
        light: "#ffffff",
      },
    }).then(setQrDataUrl);
  }, [address]);

  const handleCopy = async () => {
    const success = await copyToClipboard(address);
    if (success) {
      setCopied(true);
      toast.success("Address copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error("Failed to copy address");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-center" style={{ color: 'var(--text-primary)' }}>{label || "Receive"}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-center space-y-4">
        {qrDataUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qrDataUrl}
            alt="QR Code"
            className="rounded-lg"
            style={{ border: '1px solid var(--border-color)' }}
          />
        )}
        <div className="w-full space-y-2">
          <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
            Address
          </p>
          <code
            className="block text-xs p-3 rounded-lg text-center break-all"
            style={{
              backgroundColor: 'var(--bg-tertiary)',
              color: 'var(--text-primary)',
            }}
          >
            {address}
          </code>
        </div>
        <Button onClick={handleCopy} className="w-full">
          {copied ? (
            <>
              <Check className="h-4 w-4 mr-2" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 mr-2" />
              Copy Address
            </>
          )}
        </Button>
      </CardContent>
    </Card>
  );
}
