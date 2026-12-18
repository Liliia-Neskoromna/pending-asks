# pending-asks

Панель Claude Code, що збирає дозволи й питання з усіх чатів в одне вікно: відповісти можна кнопками «Дозволити», «Відхилити» або «У чаті».

## Встановлення

У терміналі, в рядку Claude Code:

```
/plugin install pending-asks --marketplace Liliia-Neskoromna/pending-asks
```

Зі shell:

```
claude plugin install pending-asks --marketplace Liliia-Neskoromna/pending-asks
```

У десктопному застосунку: + біля поля вводу → Plugins → Add marketplace → `Liliia-Neskoromna/pending-asks` → Add plugin.

Плагін запрацює в новому чаті.

## Оновлення

```
claude plugin update pending-asks@pending-asks
```

## Як повідомити про помилку

1. У чаті, де щось пішло не так, введи `/pending-asks-report`.
2. Створи issue: https://github.com/Liliia-Neskoromna/pending-asks/issues/new — опиши, що робила і що сталося.
3. Прикріпи файл `~/.claude/pending-asks/report.txt`.

Журнал не містить команд, шляхів чи назв чатів: лише час, випадкові id чатів і викликів, назви інструментів, відповіді й тексти помилок.

## Що варто знати

- Назви чатів і короткі описи дозволів генерує модель Haiku, тож це витрачає трохи ваших токенів.
- Журнал запитів і відповідей пишеться в `~/.claude/pending-asks/logs/`, окремий файл на кожен чат.
- У десктопному застосунку вікно дозволу в чаті не закривається після відповіді з панелі: його треба підтвердити й там.
