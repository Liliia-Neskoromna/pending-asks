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

## Що варто знати

- Назви чатів і короткі описи дозволів генерує модель Sonnet, тож це витрачає ваші токени.
- Журнал запитів і відповідей пишеться в `~/.claude/pending-asks/log.txt`.
- У десктопному застосунку вікно дозволу в чаті не закривається після відповіді з панелі: його треба підтвердити й там.
