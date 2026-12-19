import re,sys
t=open(sys.argv[1]).read()
lim={"Name":30,"Subtitle":30,"Promotional text":170,"Keywords":100,"Description":4000,"What's New":4000}
for m in re.finditer(r"^## ([^\n]+?) \(\d+[^\n]*\n(.*?)(?=^## |\Z)",t,re.S|re.M):
    k=m.group(1).split(" (")[0]; v=m.group(2).strip()
    if k in lim: print(f"{k}: {len(v)}/{lim[k]} {'OK' if len(v)<=lim[k] else 'TOO LONG'}")
kw=re.search(r"## Keywords.*?\n(.+)",t).group(1).strip()
print("keyword spaces:", " " in kw, "| repeats name/subtitle:", [w for w in kw.split(",") if w in "jyt partner sell textiles track orders".split()])
