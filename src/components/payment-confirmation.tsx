"use client";
import { useEffect } from "react";
import { clearCart } from "@/stores/cart";

export default function PaymentConfirmation({ aprobado }: { aprobado: boolean }) {
  useEffect(() => {
    if (!aprobado) return;
    localStorage.removeItem("cart-v1");
    clearCart();
  }, [aprobado]);

  return null;
}
