# Product Master sync (Stock Count)

Kim, 20 Nov 2026: the Stock Count app reads the Product Master from the Excel file in OneDrive
`00. Data Warehouse\Master Data (All)\Product Master\Product Master (in use)`, sheet **Product Master**,
so it no longer has to be typed into the Google Sheet.

- `sync-product-master.ps1` reads the newest `ISI Steel - Master Data - Product - *.xlsx` (a file with "Final" in its name wins) with Excel and posts it to the Stock Count Apps Script (`action: pmSync`). It only sends when the file changed. The result is written to `sync-log.txt`.
- The Apps Script replaces the **Product Master** tab. Kg/PC and UoM are not in the Excel yet, so the values already in the tab are kept for each material. A `Kg/PC` or `UoM` column in the Excel wins once it is added.
- `install.cmd` copies the files to `%LOCALAPPDATA%\iSteel\Product Master Sync` and creates the hourly Windows task "iSteel Product Master Sync" there (the OneDrive folder name has "&", which broke the task), then sends once.
- `sync-key.txt` (not in git) holds the key. The same value goes in the Apps Script **Script properties** as `PM_SYNC_KEY`.

## Nightly master data copy (28 Nov 2026)

install.cmd also adds the task "iSteel Master Data Backup" (every night 23:00). It saves a read-only Excel copy of the Google Sheet "Master Data - All - For Apps" as `Master Data (All)\Master Data - All - For Apps (app copy).xlsx`. Edit only the Google Sheet; the copy is overwritten every night.

## SAP files from OneDrive (3 Dec 2026)

install.cmd also adds the hourly task "iSteel SAP File Sync" (`sync-sap-files.ps1`). For MB51, MB52 and EWM it takes the newest file in OneDrive `00. Data Warehouse\SAP Report Raw Data` (folders `Material Movement Data MB51`, `Stock Reports MB52`, `EWM Stock Report`, subfolders included; "Final" in the name wins), saves it as CSV with Excel, zips it and posts it to the app (`action: sapFilePush`, same key). SAP check and Movements › MB51 load it by themselves. Log: `sap-sync-log.txt`.

Suggested daily names: `MB51 - Material Movement Report - YYYY-MM-DD.xlsx`, `MB52 - Warehouse Stock - YYYY-MM-DD.xlsx`, `EWM - Stock by Bin - YYYY-MM-DD.xlsx`.
