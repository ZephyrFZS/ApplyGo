"""Small explicitly fictional PDF fixtures; no real resume or external service."""
from pathlib import Path
from reportlab.pdfgen import canvas
OUT=Path(__file__).resolve().parents[1]/'tests/fixtures/documents'
def pdf(name):
 c=canvas.Canvas(str(OUT/name),pagesize=(612,792),pageCompression=0,invariant=1)
 c.setTitle('FICTIONAL ApplyGo reading-order regression');c.setAuthor('ApplyGo fictional fixtures');c.setFont('Helvetica',9);return c
def text(c,s,x,y):c.drawString(x,y,s)
c=pdf('resume-en-sidebar-cross-page.pdf')
for s,y in [('FICTIONAL RESUME',750),('Name: Taylor Sample',730),('Email: taylor@example.test',715),('Technical Skills',690),('Python and SQL',670)]:text(c,s,50,y)
for s,y in [('Work Experience',700),('Example Labs Inc Product Manager Jan 2023 - Present',680),('- Built a fictional workflow.',650)]:text(c,s,300,y)
c.showPage();c.setFont('Helvetica',9)
for s,y in [('Awards',700),('Fictional campus prize',680),('Fictional test data only',660)]:text(c,s,50,y)
for s,y in [('- Reduced duplicate steps in the same fictional project.',700),('- Documented the same workflow.',680)]:text(c,s,300,y)
c.save()
c=pdf('resume-en-right-dates.pdf')
for s,y in [('Name: Taylor Sample',755),('Email: taylor@example.test',735),('Work Experience',710),('Example Labs Inc Product Analyst',680),('- Analysed fictional requirements.',655),('Sample Studio Inc Product Manager',610),('- Delivered a fictional feature.',585)]:text(c,s,60,y)
text(c,'Jan 2021 - Dec 2022',440,680);text(c,'Jan 2023 - Jun 2024',440,610);c.save()
c=pdf('resume-en-promotion.pdf')
for s,y in [('Name: Taylor Sample',755),('Email: taylor@example.test',735),('Work Experience',710),('Example Labs Inc Product Analyst Jan 2021 - Dec 2022',680),('- Analysed fictional requirements.',655)]:text(c,s,60,y)
c.showPage();c.setFont('Helvetica',9)
text(c,'Example Labs Inc Product Manager Jan 2023 - Jun 2024',60,730);text(c,'- Delivered a fictional feature.',60,705);c.save()
print('Generated 3 fictional PDF fixtures (5 pages), unchanged dates and text are the independent oracle.')
