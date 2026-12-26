from fetch import *
import re
for y in [2024,2025,2026]:
 get('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/'+str(y)+'/all?type=daily_treasury_yield_curve&field_tdr_date_value='+str(y)+'&page&_format=csv','raw/rates'+str(y))
get('https://raw.githubusercontent.com/fja05680/sp500/master/S%26P%20500%20Historical%20Components.csv','raw/sp500.csv')
for y in [2025,2026]:
 get('https://www.newyorkfed.org/research/calendars/nationalecon_cal#/calendar'+str(y),'raw/calendar'+str(y))
for page in range(1,17):
 p='raw/nasa'+str(page)
 if not get(f'https://www.nasa.gov/wp-json/wp/v2/press-release?per_page=50&page={page}&after=2024-11-01T00:00:00&_fields=date_gmt,modified_gmt,link,title',p):break
 if len(json.loads(Path(p).read_bytes()))<50:break
for page in range(1,125):
 p='raw/nv'+str(page)
 if not get(f'https://nvidianews.nvidia.com/news?page={page}',p):break
 dates=re.findall(r'index-item-text-info-date">([^<]+)</span>',Path(p).read_text())
 if not dates or '2024' in dates[-1]:break
