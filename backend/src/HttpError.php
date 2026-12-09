<?php
declare(strict_types=1);

namespace App;

/** An error that is safe to show to the client, with its HTTP status. */
final class HttpError extends \RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}
