#!/bin/zsh
# Trade the Moodle password for the app token, on this Mac only. The password goes to
# moodle.ncku.edu.tw and nowhere else: it is not saved, shown, or passed as a command argument.
read "username?Moodle 帳號："
read -s "password?密碼（不會顯示）："
echo
reply=$(printf %s "$password" | curl -sS --max-time 20 \
  --data-urlencode "username=$username" --data-urlencode password@- -d service=moodle_mobile_app \
  https://moodle.ncku.edu.tw/login/token.php) || exit 1
unset password
token=$(printf %s "$reply" | plutil -extract token raw -o - - 2>/dev/null)
if [[ ! $token =~ '^[0-9a-f]{32}$' ]]; then
  echo "沒有拿到 token：$(printf %s "$reply" | plutil -extract error raw -o - - 2>/dev/null)"
  exit 1
fi
printf %s "$token" | pbcopy
echo "token 已複製。請到試算表的 Moodle 選單貼上，它等同你的 Moodle 帳號，不要貼到別的地方。"
read "?貼好後按 Enter 清除剪貼簿。"
pbcopy </dev/null
