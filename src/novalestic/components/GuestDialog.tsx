import React, { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useShop } from "../context/ShopContext";

export const GuestDialog: React.FC = () => {
  const { guestDialogOpen, setGuestDialogOpen, loginAsGuest } = useShop();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    loginAsGuest({ name: n.slice(0, 80), phone: phone.trim().slice(0, 30) });
  };

  return (
    <Dialog open={guestDialogOpen} onOpenChange={setGuestDialogOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-serif-luxury text-2xl">Continue as guest</DialogTitle>
          <DialogDescription>
            No password needed. We'll remember your saved pieces and cart on this device.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="guest-name">Your name</Label>
            <Input id="guest-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="guest-phone">WhatsApp number (optional)</Label>
            <Input id="guest-phone" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} inputMode="tel" />
          </div>
          <button
            type="submit"
            className="w-full rounded-full bg-primary text-primary-foreground py-3 text-sm font-medium hover:opacity-90"
          >
            Continue
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
};
