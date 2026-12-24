"""Stop a bad import before it is published.

Usage: python check_data.py OLD_SUMMARY_JSON NEW_DATA_DIR
Exits with an error if the new data looks incomplete next to the old.
"""
import json, os, sys

old = json.load(open(sys.argv[1]))
new = json.load(open(os.path.join(sys.argv[2], 'summary.json')))
problems = []
if new['year'] == old['year']:
    if new['through'] < old['through']:
        problems.append(f"data ends {new['through']}, earlier than the {old['through']} already published")
    if new['mapped'] < old['mapped'] * 0.98:
        problems.append(f"only {new['mapped']:,} requests, down from {old['mapped']:,}")
if new['neighborhoods'] != old['neighborhoods']:
    problems.append('the list of neighborhoods changed')
other = new['categories'].index('Other') if 'Other' in new['categories'] else None
if other is not None:
    share = sum(sum(n[other]) for n in new['counts']) / new['mapped']
    if share > 0.10:
        problems.append(f"{share:.0%} of requests fell into Other; the City may have renamed its request types")
for i, n in enumerate(new['neighborhoods']):
    p = json.load(open(os.path.join(sys.argv[2], 'points', n['slug'] + '.json')))
    if len(p['x']) != sum(map(sum, new['counts'][i])) or p['sig'] != new['sig']:
        problems.append(f"{n['name']}: dots don't match the totals")
if problems:
    sys.exit('Not publishing:\n- ' + '\n- '.join(problems))
print(f"OK: {new['mapped']:,} requests through {new['through']} (was {old['mapped']:,} through {old['through']})")
