$ErrorActionPreference = "Stop"

$source = "C:\Continua"
$site = "C:\inetpub\Continua"

# The site runs from a shadow copy of its files (see web.config), so they can be overwritten while
# it is up: the app restarts by itself once they change, with no app_offline.htm needed.
dotnet publish "$source\Continua.csproj" -c Release -o $site --nologo -v q
if ($LASTEXITCODE -ne 0) {
    throw "dotnet publish failed."
}

# Publishing leaves behind the scripts that are no longer in the project, which would be bundled
# with the rest.
Get-ChildItem "$site\wwwroot\js" -Recurse -File -Filter *.js |
    Where-Object { -not (Test-Path ($_.FullName.Replace($site, $source))) } |
    Remove-Item

# The app lists the scripts as it starts, so it's restarted now that they're all there.
(Get-Item "$site\web.config").LastWriteTime = Get-Date
