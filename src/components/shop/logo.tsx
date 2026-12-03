// Логотип Zetashop — фирменная картинка (кукла с мишкой, public/logo.png).

export function ShopLogo({ className = "" }: { className?: string }) {
  return (
    <img src="/logo.png" alt="Zetashop" className={className} draggable={false} />
  );
}
