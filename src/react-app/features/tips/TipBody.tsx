/**
 * 生成 tip 本文。http / https URL だけをリンクにする。
 */
import { extractHttpUrls } from "@shared/tips";

interface TipBodyProps {
  body: string;
}

export default function TipBody({ body }: TipBodyProps) {
  const urls = extractHttpUrls(body);
  if (urls.length === 0) {
    return <p className="whitespace-pre-wrap">{body}</p>;
  }

  const parts: Array<{ type: "text" | "url"; value: string }> = [];
  let rest = body;
  for (const url of urls) {
    const index = rest.indexOf(url);
    if (index === -1) continue;
    if (index > 0) {
      parts.push({ type: "text", value: rest.slice(0, index) });
    }
    parts.push({ type: "url", value: url });
    rest = rest.slice(index + url.length);
  }
  if (rest.length > 0) {
    parts.push({ type: "text", value: rest });
  }

  return (
    <p className="whitespace-pre-wrap">
      {parts.map((part, index) =>
        part.type === "url" ? (
          <a
            key={`${part.value}-${index}`}
            href={part.value}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-4"
          >
            {part.value}
          </a>
        ) : (
          <span key={`${part.value}-${index}`}>{part.value}</span>
        ),
      )}
    </p>
  );
}
