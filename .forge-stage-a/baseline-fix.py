from pathlib import Path

def patch(path, pairs):
    p = Path(path)
    s = p.read_text()
    for old, new in pairs:
        if s.count(old) != 1:
            raise SystemExit(f"Unexpected source: {p}")
        s = s.replace(old, new, 1)
    p.write_text(s)

patch('apps/desktop/src/features/chat/ChatView.tsx', [
    ('import { useEffect,',
     'import { memo, useEffect,'),
    ('export function ChatView()',
     'const StableMessage = memo(ChatMessageItem);\n\nexport function ChatView()'),
    ('<ChatMessageItem key={message.id}',
     '<StableMessage key={message.id}'),
])

patch('apps/desktop/src/features/chat/ChatMessageItem.tsx', [
    ('message.content ? <ReactMarkdown',
     'message.content ? message.status === \'streaming\' ? <div dir="auto" style={{ whiteSpace: \'pre-wrap\' }}>{message.content}</div> : <ReactMarkdown'),
])

patch('apps/desktop/src/hooks/useChat.ts', [
    ("import { useAppStore } from '../store';",
     "import { useAppStore } from '../store';\nimport { createTokenBatch } from './tokenBatch';"),

    ('    controllers.set(session.id, controller);',
     '''    controllers.set(session.id, controller);
    const batch = createTokenBatch(text => {
      useAppStore.getState().updateMessage(session.id, assistantMessage.id, message => ({
        ...message,
        content: message.content + text,
      }));
    });'''),

    ('''        if (chunk.type === 'text' && chunk.text) {
          useAppStore.getState().updateMessage(session.id, assistantMessage.id, (message) => ({
            ...message, content: message.content + chunk.text, status: 'streaming',
          }));
        }''',
     "        if (chunk.type === 'text' && chunk.text) batch.push(chunk.text);"),

    ("        if (chunk.type === 'done') {",
     "        if (chunk.type === 'done') {\n          batch.flush();"),

    ('      const finalMessage =',
     '      batch.flush();\n      const finalMessage ='),

    ('    } catch (error) {',
     '    } catch (error) {\n      batch.flush();'),
])

print("Baseline streaming fix applied")

patch('apps/desktop/src/app/App.tsx', [
    (
        'void i18n.changeLanguage(settings.language);',
        'if (i18n.language !== settings.language) void i18n.changeLanguage(settings.language);'
    ),
])
