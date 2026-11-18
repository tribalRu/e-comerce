import curl_cffi
from bs4 import BeautifulSoup
import json
import logging
import re
import os
import argparse
from urllib.parse import urljoin, urlparse

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

def sanitize_filename(name):
    """Очищает строку, чтобы её можно было использовать как имя папки."""
    # Заменяем все не-буквенно-цифровые символы на подчеркивания
    return re.sub(r'[^a-zA-Z0-9_\-]', '_', name)[:50].strip('_')

def download_images(image_urls, folder_name):
    """Скачивает картинки по списку ссылок в указанную папку."""
    if not os.path.exists(folder_name):
        os.makedirs(folder_name, exist_ok=True)
        logging.info(f"Создана папка: {folder_name}")

    downloaded_count = 0
    for url in image_urls:
        try:
            parsed_url = urlparse(url)
            filename = os.path.basename(parsed_url.path)
            
            if not filename:
                continue

            filepath = os.path.join(folder_name, filename)

            # Пропускаем, если файл уже скачан
            if os.path.exists(filepath):
                logging.info(f"⏩ Файл уже существует: {filename}")
                continue

            logging.info(f"⬇️ Скачивание: {filename}...")
            response = curl_cffi.get(url, impersonate="chrome", timeout=30)
            response.raise_for_status()

            with open(filepath, 'wb') as f:
                f.write(response.content)
                
            downloaded_count += 1
            
        except Exception as e:
            logging.error(f"❌ Ошибка при скачивании {url}: {e}")
            
    logging.info(f"✅ Скачивание завершено. Загружено новых файлов: {downloaded_count}")

def scrape_youloveit_page(page_url):
    try:
        logging.info(f"Запрос к {page_url}...")
        response = curl_cffi.get(page_url, impersonate="chrome", timeout=30)
        
        if response.status_code != 200:
            logging.error(f"Ошибка {response.status_code} при запросе {page_url}")
            return None

        html_text = response.text
        soup = BeautifulSoup(html_text, "lxml")
        
        result = {
            "url": page_url,
            "title": None,
            "release_date": None,
            "image_urls": []
        }

        # 1. Заголовок
        title_el = soup.find('h1')
        if title_el:
            result["title"] = title_el.get_text(strip=True)

        # 2. Дата релиза
        text_content = soup.get_text()
        date_match = re.search(r'Release date:\s*([A-Za-z]+\s+\d{1,2},\s*\d{4})', text_content, re.IGNORECASE)
        if date_match:
            result["release_date"] = date_match.group(1)

        # 3. Поиск картинок
        image_urls = set()
        raw_matches = re.findall(r'https?://[^"\'\s]+?youloveit\.com[^"\'\s]+?\.(?:jpg|jpeg|png|webp)', html_text, re.IGNORECASE)
        raw_matches_rel = re.findall(r'/uploads/[^"\'\s]+?\.(?:jpg|jpeg|png|webp)', html_text, re.IGNORECASE)

        for match in raw_matches + raw_matches_rel:
            clean_url = match.strip('\'"()[]{}')
            abs_url = urljoin(page_url, clean_url)
            if not any(x in abs_url.lower() for x in ['logo', 'icon', 'avatar', 'smile', 'sprite']):
                image_urls.add(abs_url)

        for img in soup.find_all('img'):
            img_src = img.get('data-src') or img.get('data-original')
            if img_src:
                abs_url = urljoin(page_url, img_src)
                if re.search(r'\.(jpg|jpeg|png|webp)', abs_url, re.IGNORECASE):
                    image_urls.add(abs_url)

        result["image_urls"] = list(image_urls)
        return result

    except Exception as e:
        logging.error(f"Ошибка при парсинге: {e}")
        return None

if __name__ == "__main__":
    # Настройка парсера аргументов командной строки
    parser = argparse.ArgumentParser(description="Скрапер картинок и дат с youloveit.com")
    parser.add_argument("url", help="Ссылка на страницу товара (например, https://www.youloveit.com/dolls/5102-...)")
    parser.add_argument("--outdir", default="youloveit_pics", help="Базовая папка для сохранения картинок (по умолчанию: youloveit_pics)")
    parser.add_argument("--json", default="youloveit_data.json", help="Файл JSON для сохранения метаданных (по умолчанию: youloveit_data.json)")
    
    args = parser.parse_args()

    # Запускаем парсинг
    data = scrape_youloveit_page(args.url)
    
    if data:
        print("\n" + "="*50)
        print(f"✅ Страница: {data['title']}")
        print(f"📅 Дата релиза: {data['release_date']}")
        print(f"🖼️ Найдено уникальных картинок: {len(data['image_urls'])}")
        print("="*50 + "\n")

        # Создаем уникальную папку для этого товара
        folder_suffix = sanitize_filename(data['title']) if data['title'] else "unknown_item"
        # Если папка не была задана явно пользователем, добавляем имя товара к базовой папке
        final_folder = os.path.join(args.outdir, folder_suffix) 

        # Скачиваем картинки
        logging.info(f"Начинаем скачивание в папку: {final_folder}")
        download_images(data['image_urls'], folder_name=final_folder)

        # Сохраняем/дополняем JSON
        all_results = []
        if os.path.exists(args.json):
            with open(args.json, 'r', encoding='utf-8') as f:
                try:
                    all_results = json.load(f)
                except json.JSONDecodeError:
                    pass # Если файл пустой или битый

        # Проверяем, нет ли уже этой ссылки в базе, чтобы не дублировать
        if not any(item.get('url') == data['url'] for item in all_results):
            all_results.append(data)
            with open(args.json, "w", encoding="utf-8") as f:
                json.dump(all_results, f, ensure_ascii=False, indent=2)
            logging.info(f"🎉 Данные добавлены в {args.json}")
        else:
            logging.info(f"ℹ️ Данные об этой странице уже есть в {args.json}, пропускаем запись.")