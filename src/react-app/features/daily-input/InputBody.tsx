interface InputBodyProps {
  body: string;
}

export default function InputBody({ body }: InputBodyProps) {
  return <p className="whitespace-pre-wrap">{body}</p>;
}
