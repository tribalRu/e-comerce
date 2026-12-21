// HTML-шаблоны писем о заказе из дизайна zetashop-emails.
// Вёрстка табличная с инлайн-стилями (требование почтовых клиентов).
// Плейсхолдеры вида {{order_number}} подставляет order-email.ts;
// блок между <!-- ITEMS_START --> и <!-- ITEMS_END --> повторяется
// для каждой позиции заказа.

/** order-confirmed */
export const ORDER_CONFIRMED = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Спасибо за заказ {{order_number}}</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Мы получили ваш заказ и скоро передадим его в доставку.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Спасибо за заказ, {{first_name}}!</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Мы получили ваш заказ и уже занимаемся им. Как только он будет передан в доставку, мы сразу напишем.</div>
  </td></tr>

  <!-- Трекер статуса -->
  <tr><td class="pad" style="padding:24px 36px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:800 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Оформлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">2</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Отправлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">3</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">В пути</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">4</td></tr></table></td><td></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Доставлен</div></td></tr></table></td></tr>

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Ожидаемая доставка</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{eta}}</div></td>
    </tr></table>
  </td></tr>
  

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Посмотреть заказ</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Мы пришлём ещё одно письмо, когда статус заказа изменится.</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** order-shipped */
export const ORDER_SHIPPED = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Заказ {{order_number}} отправлен</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Ваш заказ уже в пути к вам.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Ваш заказ отправлен, {{first_name}}!</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Посылка передана в доставку. Следите за статусом по кнопке ниже.</div>
  </td></tr>

  <!-- Трекер статуса -->
  <tr><td class="pad" style="padding:24px 36px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Оформлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:800 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Отправлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">3</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">В пути</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">4</td></tr></table></td><td></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Доставлен</div></td></tr></table></td></tr>

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Ожидаемая доставка</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{eta}}</div></td>
    </tr></table>
  </td></tr>
  

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Отследить заказ</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Мы напишем ещё раз, когда заказ будет доставлен.</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** order-delivered */
export const ORDER_DELIVERED = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Заказ {{order_number}} доставлен</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Ваш заказ доставлен. Приятных покупок!&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Заказ доставлен, {{first_name}}!</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Надеемся, всё пришлось по душе. Если что-то не так — просто ответьте на это письмо, мы поможем.</div>
  </td></tr>

  <!-- Трекер статуса -->
  <tr><td class="pad" style="padding:24px 36px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Оформлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Отправлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">В пути</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#D80000" style="height:4px;line-height:4px;font-size:0;background:#D80000">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td></td></tr></table>
<div style="font:800 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Доставлен</div></td></tr></table></td></tr>

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Доставлен</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{eta}}</div></td>
    </tr></table>
  </td></tr>
  

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Посмотреть заказ</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Спасибо, что выбрали Zetashop 🧸</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** order-cancelled-unpaid */
export const ORDER_CANCELLED_UNPAID = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Заказ {{order_number}} отменён</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Заказ отменён. Оплата не списывалась.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Заказ отменён, {{first_name}}</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Причина: {{cancel_reason}}. Если остались вопросы или вы хотите оформить заказ заново, просто ответьте на это письмо.</div>
  </td></tr>

  <!-- Трекер статуса -->
  

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Отменён</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{cancel_date}}</div></td>
    </tr></table>
  </td></tr>
  <tr><td class="pad" style="padding:14px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:2px solid #F0E1CB;border-radius:14px"><tr><td style="padding:14px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font:800 15px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Оплата</td>
        <td align="right"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#7A6A5E" style="background:#7A6A5E;border-radius:12px;padding:3px 10px;font:800 11px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;white-space:nowrap">Не списывалась</td></tr></table></td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="padding-top:6px"><tr><td colspan="2" style="padding:4px 0 0;font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Оплата по этому заказу не поступала, деньги с вашей карты или счёта не списывались.</td></tr></table>
    </td></tr></table></td></tr>

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Вернуться в магазин</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Надеемся увидеть вас снова. Zetashop 🧸</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** order-cancelled-paid */
export const ORDER_CANCELLED_PAID = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Заказ {{order_number}} отменён</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Заказ отменён. Подробности внутри.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Заказ отменён, {{first_name}}</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Причина: {{cancel_reason}}. Если это произошло не по вашей инициативе или остались вопросы, просто ответьте на это письмо.</div>
  </td></tr>

  <!-- Трекер статуса -->
  

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Отменён</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{cancel_date}}</div></td>
    </tr></table>
  </td></tr>
  <tr><td class="pad" style="padding:14px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:2px solid #F0E1CB;border-radius:14px"><tr><td style="padding:14px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font:800 15px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Возврат средств</td>
        <td align="right"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#7A6A5E" style="background:#7A6A5E;border-radius:12px;padding:3px 10px;font:800 11px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;white-space:nowrap">Заказ отменён</td></tr></table></td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="padding-top:6px"><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">К возврату</td><td align="right" style="padding:3px 0;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#1E8E4E;white-space:nowrap">{{refund_amount}}</td></tr><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Способ возврата</td><td align="right" style="padding:3px 0;font:800 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{payment_method}}</td></tr><tr><td colspan="2" style="padding:6px 0 0;font:400 13px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{refund_note}}</td></tr></table>
    </td></tr></table></td></tr>

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Вернуться в магазин</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Надеемся увидеть вас снова. Zetashop 🧸</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** payment-awaiting */
export const PAYMENT_AWAITING = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Ожидаем оплату заказа {{order_number}}</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Заказ оформлен, осталось его оплатить.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Осталось оплатить заказ, {{first_name}}</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Заказ оформлен, но пока не оплачен. Оплатите его по кнопке ниже, и мы сразу возьмёмся за сборку.</div>
  </td></tr>

  <!-- Трекер статуса -->
  <tr><td class="pad" style="padding:24px 36px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:800 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Оформлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">2</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Отправлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">3</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">В пути</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">4</td></tr></table></td><td></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Доставлен</div></td></tr></table></td></tr>

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Оплатить до</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{pay_until}}</div></td>
    </tr></table>
  </td></tr>
  <tr><td class="pad" style="padding:14px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:2px solid #F0E1CB;border-radius:14px"><tr><td style="padding:14px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font:800 15px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Оплата</td>
        <td align="right"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FFC83D" style="background:#FFC83D;border-radius:12px;padding:3px 10px;font:800 11px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2b1b12;white-space:nowrap">Ожидает оплаты</td></tr></table></td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="padding-top:6px"><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">К оплате</td><td align="right" style="padding:3px 0;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Способ оплаты</td><td align="right" style="padding:3px 0;font:800 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{payment_method}}</td></tr></table>
    </td></tr></table></td></tr>

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Оплатить заказ</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Если вы уже оплатили, просто проигнорируйте это письмо.</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** payment-paid */
export const PAYMENT_PAID = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Заказ {{order_number}} полностью оплачен</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Оплата получена. Передаём заказ в работу.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Заказ оплачен, {{first_name}}!</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Мы получили полную оплату и передаём заказ в работу. Следующее письмо придёт, когда он будет отправлен.</div>
  </td></tr>

  <!-- Трекер статуса -->
  <tr><td class="pad" style="padding:24px 36px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:800 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Оформлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">2</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Отправлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">3</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">В пути</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">4</td></tr></table></td><td></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Доставлен</div></td></tr></table></td></tr>

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Ожидаемая доставка</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{eta}}</div></td>
    </tr></table>
  </td></tr>
  <tr><td class="pad" style="padding:14px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:2px solid #F0E1CB;border-radius:14px"><tr><td style="padding:14px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font:800 15px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Оплата</td>
        <td align="right"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#1E8E4E" style="background:#1E8E4E;border-radius:12px;padding:3px 10px;font:800 11px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;white-space:nowrap">Оплачено полностью</td></tr></table></td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="padding-top:6px"><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Оплачено</td><td align="right" style="padding:3px 0;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#1E8E4E;white-space:nowrap">{{total}}</td></tr><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Дата платежа</td><td align="right" style="padding:3px 0;font:800 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{payment_date}}</td></tr><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Способ оплаты</td><td align="right" style="padding:3px 0;font:800 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{payment_method}}</td></tr></table>
    </td></tr></table></td></tr>

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Посмотреть заказ</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Спасибо, что выбрали Zetashop 🧸</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** payment-prepaid */
export const PAYMENT_PREPAID = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Предоплата по заказу {{order_number}} получена</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){
    .wrap{width:100%!important}
    .pad{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
  }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<!-- Прехедер: серый текст рядом с темой в списке писем -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Мы получили вашу предоплату {{paid_amount}}.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<!-- ШАПКА: логотип -->
<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<!-- КАРТОЧКА -->
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

  <!-- Заголовок -->
  <tr><td class="pad" style="padding:30px 36px 6px">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Предоплата получена, {{first_name}}!</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Спасибо! Мы зарезервировали ваш заказ. Оставшуюся часть нужно оплатить по условиям заказа.</div>
  </td></tr>

  <!-- Трекер статуса -->
  <tr><td class="pad" style="padding:24px 36px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#D80000" style="width:30px;height:30px;border-radius:15px;background:#D80000;color:#ffffff;font:bold 16px/30px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">&#10003;</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:800 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:8px">Оформлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">2</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Отправлен</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">3</td></tr></table></td><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">В пути</div></td><td width="25%" align="center" valign="top" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#E6DACB" style="height:4px;line-height:4px;font-size:0;background:#E6DACB">&nbsp;</td></tr></table></td><td width="30" style="width:30px;padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#ffffff" style="width:30px;height:30px;border-radius:15px;border:2px solid #E6DACB;background:#ffffff;color:#E6DACB;font:bold 13px/26px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif">4</td></tr></table></td><td></td></tr></table>
<div style="font:600 12px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Доставлен</div></td></tr></table></td></tr>

  <!-- Номер, дата, ожидаемая доставка -->
  <tr><td class="pad" style="padding:20px 36px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px">
    <tr>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Заказ №</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</div><div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">от {{order_date}}</div></td>
      <td width="50%" valign="top" style="padding:14px 18px"><div style="font:700 11px/14px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px">Ожидаемая доставка</div><div style="font:800 16px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{eta}}</div></td>
    </tr></table>
  </td></tr>
  <tr><td class="pad" style="padding:14px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:2px solid #F0E1CB;border-radius:14px"><tr><td style="padding:14px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font:800 15px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Оплата</td>
        <td align="right"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FFC83D" style="background:#FFC83D;border-radius:12px;padding:3px 10px;font:800 11px/16px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2b1b12;white-space:nowrap">Предоплата внесена</td></tr></table></td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="padding-top:6px"><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Внесено</td><td align="right" style="padding:3px 0;font:800 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#1E8E4E;white-space:nowrap">{{paid_amount}}</td></tr><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Осталось оплатить</td><td align="right" style="padding:3px 0;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{remaining_amount}}</td></tr><tr><td style="padding:3px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Дата платежа</td><td align="right" style="padding:3px 0;font:800 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{payment_date}}</td></tr></table>
    </td></tr></table></td></tr>

  <!-- Кнопка -->
  <tr><td class="pad" align="center" style="padding:22px 36px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000">
        <a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Посмотреть заказ</a>
      </td></tr></table>
  </td></tr>

  <!-- Товары -->
  <tr><td class="pad" style="padding:24px 36px 0">
    <div style="font:800 17px/22px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-bottom:10px">Ваш заказ</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<!-- ITEMS_START: повторяйте этот блок для каждой позиции -->
<tr><td style="padding:14px 0;border-top:1px solid #F0E1CB">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="80" valign="top" style="width:80px;padding-right:14px"><img src="{{item_image}}" width="80" height="80" alt="" style="display:block;width:80px;height:80px;border-radius:12px;object-fit:cover;background:#FFF4E0"></td>
<td valign="top"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_name_ru}}</div>
<div style="font:400 12px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">{{item_name_en}}</div>
<div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{item_qty}} шт. &middot; {{item_price}}</div></td>
<td valign="top" align="right" style="white-space:nowrap;font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{item_total}}</td>
</tr></table></td></tr>
<!-- ITEMS_END -->
    </table>
  </td></tr>

  <!-- Итоги -->
  <tr><td class="pad" style="padding:4px 36px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding:12px 0 4px;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Товары ({{items_count}})</td><td align="right" style="padding:12px 0 4px;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;font:400 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Доставка</td><td align="right" style="padding:4px 0;font:600 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;white-space:nowrap">{{shipping}}</td></tr>
      <tr><td style="padding:10px 0 0;font:800 18px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Итого</td><td align="right" style="padding:10px 0 0;font:800 20px/24px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000;white-space:nowrap">{{total}}</td></tr>
    </table>
  </td></tr>

  <!-- Адрес -->
  <tr><td class="pad" style="padding:24px 36px 30px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #F0E1CB">
      <tr><td style="padding-top:18px"><div style="font:800 15px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">Адрес доставки</div>
      <div style="font:400 14px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:4px">{{customer_name}}<br>{{delivery_address}}</div></td></tr>
    </table>
  </td></tr>

</table>
</td></tr>

<!-- ПОДВАЛ -->
<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:600 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Мы напишем ещё раз, когда заказ будет оплачен полностью.</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;

/** order-address-changed: смена адреса или способа доставки из ЛК */
export const ORDER_ADDRESS_CHANGED = `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Доставка заказа {{order_number}} изменена</title>
<style>
  body{margin:0;padding:0;background:#FFF4E0}
  @media only screen and (max-width:620px){ .wrap{width:100%!important} .pad{padding-left:20px!important;padding-right:20px!important} .h1{font-size:24px!important;line-height:30px!important} }

  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme: dark){
    body,table[style="background:#FFF4E0"]{background:#1A1210!important}
    [style*="background:#FFF4E0;border"],[style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [style*="background:#ffffff"]{background:#2A1D18!important}
    [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [style*="background:#E6DACB"]{background:#5A463A!important}
    [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [style*="color:#D80000"]{color:#FF6B6B!important}
    [style*="color:#A80000"]{color:#FF9A9A!important}
    [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [style*="color:#E6DACB"]{color:#6B5648!important}
    [style*="solid #F0E1CB"]{border-color:#4A382E!important}
    [style*="solid #E6DACB"]{border-color:#6B5648!important}
  }
  /* Outlook.com / Outlook app */
  [data-ogsc] [style*="color:#2B1B12"]{color:#F5E9DA!important}
    [data-ogsc] [style*="color:#7A6A5E"]{color:#C9B8A6!important}
    [data-ogsc] [style*="color:#D80000"]{color:#FF6B6B!important}
    [data-ogsc] [style*="color:#A80000"]{color:#FF9A9A!important}
    [data-ogsc] [style*="color:#1E8E4E"]{color:#4CC98A!important}
    [data-ogsc] [style*="color:#E6DACB"]{color:#6B5648!important}
  [data-ogsb] body,[data-ogsb] table[style="background:#FFF4E0"]{background:#1A1210!important}
    [data-ogsb] [style*="background:#FFF4E0;border"],[data-ogsb] [style*="object-fit:cover;background:#FFF4E0"]{background:#3A2A22!important}
    [data-ogsb] [style*="background:#ffffff"]{background:#2A1D18!important}
    [data-ogsb] [style*="background:#FDECEC"]{background:#3D1C1C!important}
    [data-ogsb] [style*="background:#E6DACB"]{background:#5A463A!important}
</style>
</head>
<body style="margin:0;padding:0;background:#FFF4E0">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFF4E0">Мы обновили условия доставки вашего заказа.&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">

<tr><td align="center" style="padding:4px 0 16px">
  <a href="{{shop_url}}" style="text-decoration:none"><img src="{{logo_url}}" width="200" alt="Zetashop" style="display:block;width:200px;height:auto;border:0;font:800 28px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#D80000"></a>
</td></tr>

<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;border-top:6px solid #D80000;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
  <tr><td class="pad" style="padding:30px 36px 0">
    <div class="h1" style="font:800 28px/34px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;margin:0">Доставка заказа изменена</div>
    <div style="font:400 15px/23px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:10px">{{first_name}}, мы обновили адрес или способ доставки заказа {{order_number}}.</div>
  </td></tr>
  <tr><td class="pad" style="padding:20px 36px 0" align="left"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF4E0" style="background:#FFF4E0;border-radius:14px"><tr><td style="padding:10px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td valign="top" style="padding:7px 0;font:700 11px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px;width:38%">Заказ №</td><td valign="top" style="padding:7px 0;font:800 15px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{order_number}}</td></tr>
{{delivery_row}}
<tr><td valign="top" style="padding:7px 0;font:700 11px/18px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;text-transform:uppercase;letter-spacing:.6px;width:38%">Новый адрес</td><td valign="top" style="padding:7px 0;font:800 15px/21px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12">{{new_address}}</td></tr>
</table></td></tr></table></td></tr>
<tr><td class="pad" style="padding:22px 36px 0" align="center"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#D80000" style="background:#D80000;border-radius:12px;border-bottom:3px solid #A80000"><a href="{{order_url}}" style="display:inline-block;padding:14px 40px;font:800 16px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">Посмотреть заказ</a></td></tr></table></td></tr>
<tr><td class="pad" style="padding:20px 36px 0" align="left"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FDECEC" style="background:#FDECEC;border-radius:14px"><tr><td style="padding:14px 18px"><div style="font:800 14px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A80000">Это были не вы?</div><div style="font:400 13px/20px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#2B1B12;padding-top:4px">Сразу ответьте на это письмо или напишите нам: пока заказ не отправлен, мы сможем вернуть прежние условия доставки.</div></td></tr></table></td></tr>
  <tr><td style="padding:0 0 30px;font-size:0;line-height:0">&nbsp;</td></tr>
</table>
</td></tr>

<tr><td align="center" class="pad" style="padding:22px 24px 8px">
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E">Вопросы? Просто ответьте на это письмо или напишите на <a href="mailto:{{support_email}}" style="color:#D80000;text-decoration:none">{{support_email}}</a></div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#7A6A5E;padding-top:8px">Это автоматическое письмо о вашем заказе.</div>
  <div style="font:400 12px/19px 'Nunito','Trebuchet MS',Verdana,Arial,sans-serif;color:#A89A8D;padding-top:10px">&copy; Zetashop &middot; <a href="{{shop_url}}" style="color:#A89A8D;text-decoration:underline">zetashop.top</a></div>
</td></tr>
</table></td></tr></table>
</body></html>`;
