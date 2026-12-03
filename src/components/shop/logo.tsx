// Логотип Zetashop — фирменная картинка (кукла с мишкой, public/logo.png).

export function ShopLogo({ className = "" }: { className?: string }) {
  return (
    {/* ?v=2 — сброс кэша при замене лого (CF держит 4 ч) */}
    <img src="/logo.png?v=2" alt="Zetashop" className={className} draggable={false} />
  );
}
